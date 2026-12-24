import raw from '@/data/snow/history.json'

type Winters = Record<string, (number | null)[]>

// Past winters, built once by scripts/build-snow-history.mjs. Every list is one
// value per day from October 1 (season.ts), and every place is keyed by its id.
const data = raw as unknown as {
  snowpack: Record<string, Winters>
  depth: Record<string, Winters>
  depthThisWinter: Record<string, Record<string, number>>
  snowfall: Record<string, Winters>
  gridNormal: number[][]
}

const winters = (w: Winters | undefined, what: string) => {
  if (!w) throw new Error(`No past winters for ${what}. Add it to scripts/build-snow-history.mjs and run that.`)
  return Object.values(w)
}

export const pastSnowpack = (station: string) => winters(data.snowpack[station], station)
export const pastDepth = (station: string) => winters(data.depth[station], station)
export const pastSnowfall = (station: string) => winters(data.snowfall[station], station)
/** This winter's readings up to when the file was built; the job adds the rest. */
export const depthSoFar = (station: string): Record<string, number> => data.depthThisWinter[station] ?? {}
export const gridNormal = data.gridNormal
