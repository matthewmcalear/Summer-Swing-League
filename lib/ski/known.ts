import type { Spot } from './model'
import { km } from './route'

/** Mountains the page knows something about, found by where a trip's place is. */
export interface Known {
  name: string
  lat: number
  lon: number
  /** The resort's page of live cameras. */
  cams: string
  /**
   * Centimetres the resort counts for each one in the European model, whose
   * snow is too dense and whose map is too coarse for a single peak. From the
   * resorts' own totals in the winters of 2025-26 and 2026-27.
   */
  snow?: number
}

const KNOWN: Known[] = [
  { name: 'Kicking Horse', lat: 51.298, lon: -117.048, cams: 'https://kickinghorseresort.com/conditions/mountain-cam/', snow: 3.2 },
  { name: 'Lake Louise', lat: 51.442, lon: -116.162, cams: 'https://www.skilouise.com/mountain-cam', snow: 3.3 },
  { name: 'Fernie', lat: 49.462, lon: -115.087, cams: 'https://skifernie.com/conditions/mountain-cam/', snow: 3.7 },
  { name: 'Tremblant', lat: 46.21, lon: -74.585, cams: 'https://www.tremblant.ca/mountain-village/webcams' },
  { name: 'Val Gardena', lat: 46.556, lon: 11.72, cams: 'https://www.valgardena.it/en/webcams/' },
  { name: 'Les Arcs', lat: 45.572, lon: 6.829, cams: 'https://www.lesarcs.com/en/livecams' },
]

const CLOSE_KM = 12

export function knownAt(spot: Spot): Known | undefined {
  const [best] = [...KNOWN].sort((a, b) => km(a, spot) - km(b, spot))
  return km(best, spot) <= CLOSE_KM ? best : undefined
}

/** What to multiply the model's snowfall by at a place. */
export const snowFactor = (spot: Spot) => knownAt(spot)?.snow ?? spot.snowFactor ?? 1
