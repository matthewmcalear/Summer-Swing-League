// Past winters for /snow, downloaded once and kept in data/snow/history.json, so
// the twice-daily job never needs the past-weather API (it has a daily limit).
//
//   node scripts/build-snow-history.mjs <folder for the raw downloads>
//
// Raw files already in the folder are reused. Run it again only after adding a
// station or map area in lib/snow/config.ts, or each autumn to add a winter.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { feature, mesh } from 'topojson-client'

const cache = process.argv[2]
if (!cache) throw new Error('Where should the raw downloads go? node scripts/build-snow-history.mjs <folder>')
mkdirSync(cache, { recursive: true })

const B_C = { golden: '2A31P', fernie: '2C09Q', banff: '2C14P' }
const DEPTH = '61690SF'
const ERA5_POINTS = { selva_station: [46.565, 11.904, 2000] }
const GRID = { south: 46, north: 47.5, west: 10.5, east: 13, step: 0.25 }
const LAST_WINTER = 2025 // the last complete one: 2025-26

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function get(url) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url)
    if (res.ok) return res
    if (attempt === 6) throw new Error(`HTTP ${res.status} ${url}`)
    await wait(res.status === 429 ? 61_000 : 3000 * attempt)
  }
}
async function cached(name, load) {
  const path = join(cache, name)
  if (!existsSync(path)) writeFileSync(path, await load())
  return readFileSync(path, 'utf8')
}

const DAYS = 212
const REFERENCE = Date.UTC(2026, 9, 1)
const winterOf = (d) => (d.slice(5) >= '10-01' ? +d.slice(0, 4) : +d.slice(0, 4) - 1)
function dayIndex(d) {
  const md = d.slice(5)
  if (md === '02-29' || (md > '04-30' && md < '10-01')) return -1
  return Math.round((Date.parse(`${md >= '10-01' ? 2026 : 2027}-${md}T00:00:00Z`) - REFERENCE) / 86_400_000)
}
/** [date, value] pairs into { winter: [value for each day from Oct 1] }, keeping winters with enough readings. */
function byWinter(pairs, from, to = LAST_WINTER) {
  const winters = {}
  for (const [date, value] of pairs) {
    const i = dayIndex(date)
    const w = winterOf(date)
    if (i < 0 || w < from || w > to || value === null || Number.isNaN(value)) continue
    winters[w] ??= Array(DAYS).fill(null)
    winters[w][i] = value
  }
  for (const w of Object.keys(winters)) if (winters[w].filter((v) => v !== null).length < 150) delete winters[w]
  return winters
}

// B.C. snow stations: snowpack in mm of water, daily at 16:00 UTC.
const archive = (await cached('arch.csv', async () => (await get('https://www.env.gov.bc.ca/wsd/data_searches/snow/asws/data/SW_DailyArchive.csv')).text())).split(/\r?\n/)
const header = archive[0].split(',')
const rows = archive.slice(1).filter(Boolean).map((l) => l.split(','))
const snowpack = {}
for (const [id, code] of Object.entries(B_C)) {
  const col = header.findIndex((h) => h.startsWith(code))
  if (col < 0) throw new Error(`No column for ${code}`)
  snowpack[id] = byWinter(rows.filter((r) => r[col]).map((r) => [r[0].slice(0, 10), Number(r[col])]), 1900)
}

// South Tyrol station: snow depth in cm, the median of each day's 10-minute readings.
const depthDays = JSON.parse(
  await cached('selva_depth.json', async () => {
    const out = {}
    const now = new Date().toISOString().slice(0, 10)
    for (let y = 2016; y <= LAST_WINTER + 1; y++) {
      for (let t = Date.UTC(y, 9, 1); t < Date.UTC(y + 1, 4, 1); t += 5 * 86_400_000) {
        const from = new Date(t).toISOString().slice(0, 10)
        if (from > now) break
        const to = new Date(t + 5 * 86_400_000).toISOString().slice(0, 10)
        const url = `https://mobility.api.opendatahub.com/v2/flat/MeteoStation/snow-level/${from}/${to}?where=scode.eq.%22${DEPTH}%22,mperiod.eq.600&select=mvalidtime,mvalue&limit=-1`
        const days = {}
        for (const r of (await (await get(url)).json()).data) if (r.mvalue !== null) (days[r.mvalidtime.slice(0, 10)] ??= []).push(r.mvalue)
        for (const [d, v] of Object.entries(days)) if (d < to) out[d] = [v.sort((a, b) => a - b)[v.length >> 1], v.length]
      }
    }
    return JSON.stringify(out)
  }),
)
const depthPairs = Object.entries(depthDays).map(([d, [v]]) => [d, Math.max(0, v)])
const depth = byWinter(depthPairs, 2016)
const thisWinter = Object.fromEntries(depthPairs.filter(([d]) => winterOf(d) === LAST_WINTER + 1))

// Past weather (era5 snowfall, cm).
const era5 = (lat, lon, elev) =>
  `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}${elev ? `&elevation=${elev}` : ''}&models=era5&daily=snowfall_sum&start_date=2015-10-01&end_date=${LAST_WINTER + 1}-05-31&timezone=auto`
const pairs = (daily) => daily.time.map((d, i) => [d, daily.snowfall_sum[i]])

const points = JSON.parse(
  await cached('points.json', async () => {
    const out = {}
    for (const [id, [lat, lon, elev]] of Object.entries(ERA5_POINTS)) out[id] = (await (await get(era5(lat, lon, elev))).json()).daily
    return JSON.stringify(out)
  }),
)
const snowfall = Object.fromEntries(Object.keys(ERA5_POINTS).map((id) => [id, byWinter(pairs(points[id]), 2015)]))

const grid = JSON.parse(
  await cached('grid.json', async () => {
    const out = {}
    for (let lat = GRID.south; lat <= GRID.north; lat += GRID.step) {
      const lons = []
      for (let lon = GRID.west; lon <= GRID.east; lon += GRID.step) lons.push(lon)
      const reply = await (await get(era5(lons.map(() => lat).join(), lons.join()))).json()
      reply.forEach((r, i) => (out[`${lat},${lons[i]}`] = r.daily))
      await wait(15_000)
    }
    return JSON.stringify(out)
  }),
)
/** Average new snow for each day, at each map point, in the order gridPoints() lists them. */
const gridNormal = []
for (let lat = GRID.south; lat <= GRID.north; lat += GRID.step)
  for (let lon = GRID.west; lon <= GRID.east; lon += GRID.step) {
    const daily = Object.entries(grid).find(([k]) => k.split(',').map(Number).join() === [lat, lon].join())?.[1]
    const winters = Object.values(byWinter(pairs(daily), 2015))
    gridNormal.push(Array.from({ length: DAYS }, (_, d) => Number((winters.reduce((a, w) => a + (w[d] ?? 0), 0) / winters.length).toFixed(3))))
  }

const out = new URL('../data/snow/', import.meta.url)
writeFileSync(new URL('history.json', out), JSON.stringify({ snowpack, depth: { selva_station: depth }, depthThisWinter: { selva_station: thisWinter }, snowfall, gridNormal }))

// Real borders around the map, from Natural Earth via world-atlas.
const world = createRequire(import.meta.url)('world-atlas/countries-10m.json')
const near = ([lon, lat]) => lon > GRID.west - 0.6 && lon < GRID.east + 0.6 && lat > GRID.south - 0.6 && lat < GRID.north + 0.6
const lines = []
for (const line of mesh(world, world.objects.countries, (a, b) => a !== b).coordinates) {
  let run = []
  for (const p of [...line, null]) {
    if (p && near(p)) run.push(p.map((n) => Number(n.toFixed(3))))
    else {
      if (run.length > 1) lines.push(run)
      run = []
    }
  }
}
writeFileSync(new URL('borders.json', out), JSON.stringify(lines))
console.log({
  snowpack: Object.fromEntries(Object.entries(snowpack).map(([k, v]) => [k, Object.keys(v).length])),
  depth: Object.keys(depth),
  thisWinter: Object.keys(thisWinter).length,
  snowfall: Object.keys(snowfall.selva_station),
  grid: gridNormal.length,
  borders: lines.length,
  countries: feature(world, world.objects.countries).features.length,
})
