// The trips on /snow. To add one, copy an entry; to retire one, delete it (or
// set `retired`). A new weather station or map area also needs its past winters:
// add it in scripts/build-snow-history.mjs and run that once.

export interface Place {
  id: string
  name: string
  lat: number
  lon: number
  /** Height in metres the forecast is for. */
  elev: number
}

export interface Resort extends Place {
  /** New snow in cm for each mm of water the models forecast. */
  factor: number
  /** The resort's own snow report. */
  report: string
  /** The numbers behind that report, where the resort publishes them. Shown beside the forecast, never mixed into it. */
  count?: string
}

export interface Station extends Place {
  /** Column code in the B.C. snow station files. */
  code: string
  /** Snowpack gained, mm of water, for each mm the models forecast. Refit as runs build up. */
  factor: number
}

export interface Area {
  id: string
  name: string
  station: Station
  resorts: Resort[]
}

interface TripBase {
  id: string
  /** For the switch at the top. */
  name: string
  title: string
  start: string
  end: string
  /** Last day on the line charts. */
  chartEnd: string
  timezone: string
  retired?: boolean
  avalanche: { label: string; url: string }
}

export interface SnowpackTrip extends TripBase {
  kind: 'snowpack'
  areas: Area[]
}

export interface DepthTrip extends TripBase {
  kind: 'depth'
  town: Place
  station: Place & { code: string }
  /** New snow in cm for each cm of the models' own snowfall. */
  factor: number
  report: { label: string; url: string }
  /** Places named on the map. */
  labels: { name: string; lat: number; lon: number; main?: boolean }[]
}

export type SnowTrip = SnowpackTrip | DepthTrip

const TRIPS: SnowTrip[] = [
  {
    id: 'rockies',
    kind: 'snowpack',
    name: 'Rockies',
    title: 'Canadian Rockies',
    start: '2026-12-27',
    end: '2027-01-03',
    chartEnd: '2027-01-31',
    timezone: 'America/Edmonton',
    avalanche: { label: 'Avalanche Canada', url: 'https://avalanche.ca' },
    areas: [
      {
        id: 'golden',
        name: 'Golden',
        station: { id: 'golden', name: 'Caribou Creek', code: '2A31P', lat: 51.109, lon: -117.228, elev: 2201, factor: 1.24 },
        resorts: [{ id: 'kicking-horse', name: 'Kicking Horse', lat: 51.298, lon: -117.048, elev: 2100, factor: 1.8, report: 'https://kickinghorseresort.com/conditions/snow-report/', count: 'https://kickinghorseresort.com/wp-content/themes/kallyas-child/reportData/snowReport.json' }],
      },
      {
        id: 'fernie',
        name: 'Fernie',
        station: { id: 'fernie', name: 'Morrissey Ridge', code: '2C09Q', lat: 49.447, lon: -114.975, elev: 1860, factor: 1.5 },
        resorts: [{ id: 'fernie-resort', name: 'Fernie', lat: 49.462, lon: -115.087, elev: 1700, factor: 2.5, report: 'https://skifernie.com/conditions/snow-report/', count: 'https://skifernie.com/wp-content/themes/kallyas-child/reportData/snowReport.json' }],
      },
      {
        id: 'banff',
        name: 'Banff',
        station: { id: 'banff', name: 'Floe Lake', code: '2C14P', lat: 51.06, lon: -116.137, elev: 2090, factor: 2.5 },
        resorts: [
          { id: 'sunshine', name: 'Sunshine', lat: 51.078, lon: -115.782, elev: 2350, factor: 1.45, report: 'https://www.skibanff.com/conditions' },
          { id: 'lake-louise', name: 'Lake Louise', lat: 51.442, lon: -116.162, elev: 2200, factor: 1.6, report: 'https://www.skilouise.com/snow-conditions/' },
        ],
      },
    ],
  },
  {
    id: 'selva',
    kind: 'depth',
    name: 'Selva',
    title: 'Selva, Dolomites',
    start: '2027-01-23',
    end: '2027-01-30',
    chartEnd: '2027-01-30',
    timezone: 'Europe/Rome',
    avalanche: { label: 'avalanche.report', url: 'https://avalanche.report' },
    town: { id: 'selva_town', name: 'Selva', lat: 46.556, lon: 11.758, elev: 2000 },
    station: { id: 'selva_station', name: 'Piz la Ila', code: '61690SF', lat: 46.565, lon: 11.904, elev: 2000 },
    factor: 1.4,
    report: { label: 'Val Gardena', url: 'https://www.valgardena.it' },
    labels: [
      { name: 'Selva', lat: 46.556, lon: 11.758, main: true },
      { name: 'Bolzano', lat: 46.498, lon: 11.355 },
      { name: 'Cortina', lat: 46.54, lon: 12.136 },
      { name: 'Innsbruck', lat: 47.269, lon: 11.404 },
      { name: 'Trento', lat: 46.067, lon: 11.121 },
      { name: 'Lienz', lat: 46.829, lon: 12.769 },
    ],
  },
]

export const trips = TRIPS.filter((t) => !t.retired)
export const findTrip = (id: string) => trips.find((t) => t.id === id)

/** The map: every quarter degree around the Dolomites. */
export const GRID = { south: 46, north: 47.5, west: 10.5, east: 13, step: 0.25 }
export const gridPoints = () => {
  const points: { lat: number; lon: number }[] = []
  for (let lat = GRID.south; lat <= GRID.north; lat += GRID.step) for (let lon = GRID.west; lon <= GRID.east; lon += GRID.step) points.push({ lat, lon })
  return points
}
