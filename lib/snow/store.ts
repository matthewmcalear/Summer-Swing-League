import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import type { Built, Memory, Saved, TripView } from './job'

const DDL = [
  `CREATE TABLE IF NOT EXISTS "snow_runs" (
    "id" SERIAL NOT NULL,
    "trip" TEXT NOT NULL,
    "made_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "view" JSONB,
    "saved" JSONB NOT NULL,

    CONSTRAINT "snow_runs_pkey" PRIMARY KEY ("id")
)`,
  `CREATE INDEX IF NOT EXISTS "snow_runs_trip_made_at_idx" ON "snow_runs"("trip", "made_at")`,
  `CREATE TABLE IF NOT EXISTS "snow_memory" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,

    CONSTRAINT "snow_memory_pkey" PRIMARY KEY ("key")
)`,
]

let tablesReady: Promise<void> | null = null

function ensureTables(): Promise<void> {
  tablesReady ??= (async () => {
    try {
      for (const sql of DDL) await prisma.$executeRawUnsafe(sql)
    } catch (err) {
      // Two cold starts racing on CREATE TABLE can trip a catalog conflict; fine if they exist now.
      const rows = await prisma.$queryRawUnsafe<{ t: string | null }[]>(`SELECT to_regclass('public.snow_memory')::text AS t`)
      if (!rows[0]?.t) throw err
    }
  })().catch((err) => {
    tablesReady = null
    throw err
  })
  return tablesReady
}

/** The newest saved result for a trip. */
export async function readView(trip: string): Promise<TripView | null> {
  await ensureTables()
  const row = await prisma.snowRun.findFirst({ where: { trip, NOT: { view: { equals: Prisma.DbNull } } }, orderBy: { made_at: 'desc' } })
  return (row?.view as unknown as TripView | undefined) ?? null
}

export async function readSaved(trip: string): Promise<Saved[]> {
  await ensureTables()
  const rows = await prisma.snowRun.findMany({ where: { trip }, orderBy: { made_at: 'asc' }, select: { saved: true } })
  return rows.map((r) => r.saved as unknown as Saved)
}

export async function saveRun({ view, save }: Built): Promise<void> {
  await ensureTables()
  await prisma.$transaction([
    prisma.snowRun.updateMany({ where: { trip: save.trip }, data: { view: Prisma.DbNull } }),
    prisma.snowRun.create({ data: { trip: save.trip, made_at: new Date(view.madeAt), view: view as unknown as Prisma.InputJsonValue, saved: save as unknown as Prisma.InputJsonValue } }),
  ])
}

export const memory: Memory = {
  async read(key) {
    await ensureTables()
    const row = await prisma.snowMemory.findUnique({ where: { key } })
    return (row?.value as Record<string, number> | undefined) ?? null
  },
  async write(key, value) {
    await ensureTables()
    await prisma.snowMemory.upsert({ where: { key }, update: { value }, create: { key, value } })
  },
}

// One row for each job says when it may next start, so two callers can't both start it.

export const setNext = (job: string, at: number) => prisma.snowMemory.upsert({ where: { key: job }, update: { value: at }, create: { key: job, value: at } })

export async function readNext(job: string): Promise<number | null> {
  await ensureTables()
  const row = await prisma.snowMemory.findUnique({ where: { key: job } })
  return typeof row?.value === 'number' ? row.value : null
}

/** True for exactly one caller once a job is due. It holds the job until `until`. */
export async function claim(job: string, now: number, until: number): Promise<boolean> {
  await ensureTables()
  const rows = await prisma.$queryRaw<{ key: string }[]>`
    INSERT INTO "snow_memory" ("key", "value") VALUES (${job}, to_jsonb(${until}::double precision))
    ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value"
    WHERE ("snow_memory"."value")::text::double precision <= ${now}::double precision
    RETURNING "key"`
  return rows.length === 1
}
