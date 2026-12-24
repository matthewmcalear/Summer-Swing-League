import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import type { Conditions } from './conditions'
import { EMPTY, applyAction, type Action, type SkiData } from './model'

/**
 * All trips live in one row of ski_boards. Saves only land if nobody saved in
 * between; a conflict (phone and laptop at once) re-applies on the newer row.
 */

const BOARD_ID = 'ski'
const MAX_TRIES = 8

// Deploys don't run migrations, so make sure the table exists before first use.
// Same DDL that `prisma db push` generates for the SkiBoard model.
const CREATE_TABLE = `CREATE TABLE IF NOT EXISTS "ski_boards" (
    "id" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ski_boards_pkey" PRIMARY KEY ("id")
)`

let tableReady: Promise<void> | null = null

function ensureTable(): Promise<void> {
  tableReady ??= (async () => {
    try {
      await prisma.$executeRawUnsafe(CREATE_TABLE)
    } catch (err) {
      // Two cold starts racing on CREATE TABLE can trip a catalog conflict; fine if it exists now.
      const rows = await prisma.$queryRawUnsafe<{ t: string | null }[]>(`SELECT to_regclass('public.ski_boards')::text AS t`)
      if (!rows[0]?.t) throw err
    }
  })().catch((err) => {
    tableReady = null
    throw err
  })
  return tableReady
}

async function readRow(): Promise<{ data: SkiData; version: number }> {
  await ensureTable()
  const row = await prisma.skiBoard.upsert({
    where: { id: BOARD_ID },
    update: {},
    create: { id: BOARD_ID, data: EMPTY as unknown as Prisma.InputJsonValue },
  })
  return { data: row.data as unknown as SkiData, version: row.version }
}

export const readSki = async (): Promise<SkiData> => (await readRow()).data

export async function saveAction(action: Action): Promise<SkiData> {
  for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
    const { data, version } = await readRow()
    const next = applyAction(data, action)
    const { count } = await prisma.skiBoard.updateMany({
      where: { id: BOARD_ID, version },
      data: { data: next as unknown as Prisma.InputJsonValue, version: { increment: 1 } },
    })
    if (count === 1) return next
  }
  throw new Error('Too many conflicting saves')
}

// The saved weather sits beside the trips, in a row of its own.
const CONDITIONS_ID = 'conditions'

export async function readConditions(): Promise<Conditions | null> {
  await ensureTable()
  const row = await prisma.skiBoard.findUnique({ where: { id: CONDITIONS_ID } })
  return (row?.data as unknown as Conditions | undefined) ?? null
}

export async function saveConditions(conditions: Conditions): Promise<void> {
  await ensureTable()
  const data = conditions as unknown as Prisma.InputJsonValue
  await prisma.skiBoard.upsert({ where: { id: CONDITIONS_ID }, update: { data, version: { increment: 1 } }, create: { id: CONDITIONS_ID, data } })
}
