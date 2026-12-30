// Ski hills the page has its own map of. The picture is drawn from LiDAR heights
// (Natural Resources Canada, HRDEM), looking up at the mountain from the valley.
// Runs and lifts are OpenStreetMap's (ODbL), already turned into the picture's pixels.

export type Level = 'green' | 'blue' | 'black' | 'double'

export interface Run {
  name?: string
  level: Level
  /** x, y, x, y… in the picture, from top to bottom. */
  line: number[]
  /** Metres along the run. */
  len: number
  /** Heights in metres. */
  top: number
  end: number
  /** Degrees: the whole run, and its steepest 80 m. */
  avg: number
  steep: number
}

export interface Lift {
  name: string
  /** Bottom x, y, then top x, y. */
  line: number[]
  bottom: number
  top: number
}

export interface HillData {
  /** The picture's width and height. */
  size: number[]
  view: {
    /** Latitude and longitude the formulas below start from. */
    origin: number[]
    /** Metres to the right: a constant, then per degree of longitude and of latitude. */
    across: number[]
    /** Metres away from the viewer, the same way. */
    ahead: number[]
    left: number
    top: number
    /** Metres to one pixel. */
    metres: number
    /** How much of a metre away, and of a metre up, shows as height in the picture. */
    tilt: number[]
  }
  /** Ground heights on a square grid: tenths of a metre above `base`, two bytes each. */
  heights: { left: number; near: number; step: number; cols: number; rows: number; base: number; data: string }
  lifts: Lift[]
  runs: Run[]
}

const decoded = new WeakMap<HillData, DataView>()
function heightsOf(hill: HillData): DataView {
  let view = decoded.get(hill)
  if (!view) decoded.set(hill, (view = new DataView(Uint8Array.from(atob(hill.heights.data), (c) => c.charCodeAt(0)).buffer)))
  return view
}

/** Where a place is in the picture, or null when it's off the edge of the map. */
export function spotIn(hill: HillData, lat: number, lon: number): { x: number; y: number; elev: number } | null {
  const { view: v, heights: h } = hill
  const flat = ([k, perLon, perLat]: number[]) => k + perLon * (lon - v.origin[1]) + perLat * (lat - v.origin[0])
  const across = flat(v.across)
  const ahead = flat(v.ahead)
  const col = (across - h.left) / h.step
  const row = (ahead - h.near) / h.step
  const c = Math.floor(col)
  const r = Math.floor(row)
  if (!(c >= 0 && r >= 0 && c < h.cols - 1 && r < h.rows - 1)) return null
  const grid = heightsOf(hill)
  const at = (i: number, j: number) => grid.getUint16((j * h.cols + i) * 2, true)
  const [fc, fr] = [col - c, row - r]
  const near = at(c, r) * (1 - fc) + at(c + 1, r) * fc
  const far = at(c, r + 1) * (1 - fc) + at(c + 1, r + 1) * fc
  const elev = h.base + (near * (1 - fr) + far * fr) / 10
  return { x: (across - v.left) / v.metres, y: (v.top - (ahead * v.tilt[0] + elev * v.tilt[1])) / v.metres, elev }
}

export const points = (line: number[]): [number, number][] => Array.from({ length: line.length / 2 }, (_, i) => [line[i * 2], line[i * 2 + 1]])

function distance(x: number, y: number, line: number[]): number {
  let best = Infinity
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, ay, bx, by] = line.slice(i, i + 4)
    const along = (bx - ax) ** 2 + (by - ay) ** 2
    const t = along ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / along)) : 0
    best = Math.min(best, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)))
  }
  return best
}

/** The named run or lift closest to a spot in the picture, within about 50 m. */
export function nearestTo(hill: HillData, x: number, y: number, within = 25): { name: string; level?: Level } | null {
  let best: { name: string; level?: Level } | null = null
  let gap = within
  const look = (line: number[], found: { name: string; level?: Level }) => {
    const d = distance(x, y, line)
    if (d < gap) [best, gap] = [found, d]
  }
  for (const r of hill.runs) if (r.name) look(r.line, { name: r.name, level: r.level })
  for (const l of hill.lifts) look(l.line, { name: l.name })
  return best
}

/** How steep some runs are together: the average weighs longer runs more. */
export function steepness(hill: HillData, names: string[], levels?: Level[]): { avg: number; steep: number } | null {
  const runs = hill.runs.filter((r) => r.name && names.includes(r.name) && (!levels || levels.includes(r.level)) && r.len >= 100)
  const len = runs.reduce((a, r) => a + r.len, 0)
  return len ? { avg: Math.round(runs.reduce((a, r) => a + r.avg * r.len, 0) / len), steep: Math.max(...runs.map((r) => r.steep)) } : null
}
