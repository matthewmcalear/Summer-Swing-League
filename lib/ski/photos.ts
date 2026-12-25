import type { Day, Trip } from './model'
import { km } from './route'

// Photos of the mountains themselves, found by where a trip goes. All are free
// to use with credit, which the page shows on the photo. They're cropped to fit.
// Each has a full copy and a -small one in public/ski/photos.

export interface Photo {
  file: string
  /** What's in the picture. */
  place: string
  by: string
  license: string
  source: string
  /** Pixels across in the full copy. */
  width: number
  /** The part to keep in view when it's cropped to a wide strip. */
  focus: string
  /** Used for a whole trip before others that also fit. */
  cover?: boolean
}

const PHOTOS: (Photo & { lat: number; lon: number })[] = [
  { file: 'lake-louise', place: 'Lake Louise', by: 'KarenSmith888', license: 'CC BY-SA 4.0', source: 'https://commons.wikimedia.org/w/index.php?curid=174758443', width: 1600, focus: '50% 35%', cover: true, lat: 51.442, lon: -116.162 },
  { file: 'kicking-horse', place: 'Kicking Horse', by: 'CrazyCanuck', license: 'CC BY-SA 3.0', source: 'https://commons.wikimedia.org/w/index.php?curid=12740811', width: 1600, focus: '50% 22%', lat: 51.298, lon: -117.048 },
  { file: 'fernie', place: 'Fernie', by: 'mjhbower', license: 'CC BY-SA 2.0', source: 'https://www.flickr.com/photos/27637794@N05/50628680528', width: 1024, focus: '50% 27%', lat: 49.462, lon: -115.087 },
  { file: 'sassolungo', place: 'Sassolungo, above Selva', by: 'Werner Alles', license: 'CC BY-SA 3.0', source: 'https://commons.wikimedia.org/wiki/File:Langkofel-im-Winter_0604_a.jpg', width: 1600, focus: '50% 21%', cover: true, lat: 46.556, lon: 11.758 },
  { file: 'marmolada', place: 'Marmolada', by: 'kallerna', license: 'CC BY-SA 4.0', source: 'https://commons.wikimedia.org/wiki/File:Marmolada_%2B_Sellaronda_tour_1.jpg', width: 1600, focus: '50% 70%', lat: 46.428, lon: 11.912 },
  { file: 'les-arcs', place: 'Arc 2000, Les Arcs', by: 'James Preston', license: 'CC BY 2.0', source: 'https://www.flickr.com/photos/62002696@N00/3522012550', width: 1024, focus: '50% 27%', cover: true, lat: 45.572, lon: 6.829 },
  { file: 'tremblant', place: 'Tremblant', by: 'Meg.jenk', license: 'CC BY-SA 4.0', source: 'https://commons.wikimedia.org/w/index.php?curid=79977787', width: 1600, focus: '50% 38%', cover: true, lat: 46.21, lon: -74.585 },
]

const CLOSE_KM = 9

const at = (p: { lat: number; lon: number }) => PHOTOS.find((x) => km(x, p) <= CLOSE_KM)

/** The picture behind the sign-in. */
export const SIGN_IN = PHOTOS[0]

/** The picture for a whole trip. */
export function tripPhoto(trip: Trip): Photo | undefined {
  const found = trip.spots.flatMap((s) => at(s) ?? [])
  return found.find((p) => p.cover) ?? found[0]
}

/** The picture for one day: somewhere it goes, rather than the place it sets out from. */
export function dayPhoto(trip: Trip, day: Day): Photo | undefined {
  const spot = trip.spots.find((s) => s.id === day.spot)
  const found = [...(day.stops ?? []), ...(spot ? [spot] : [])].flatMap((p) => at(p) ?? [])
  return found.find((p) => !p.cover) ?? found[0]
}
