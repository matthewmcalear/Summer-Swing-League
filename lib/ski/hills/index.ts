import type { Day, Spot, Trip } from '../model'
import { dayStops, km } from '../route'

/** Mountains with their own guide and map. The guide itself loads with its tab (app/ski/HillTab.tsx). */
export interface HillPlace {
  id: 'fernie'
  name: string
  lat: number
  lon: number
}

const HILLS: HillPlace[] = [{ id: 'fernie', name: 'Fernie', lat: 49.462, lon: -115.087 }]

/** A few lines a day from the resort's forecaster (outlook.ts). */
export const FERNIE_FORECAST = 'https://skifernie.com/conditions/alpine-weather/'

const CLOSE_KM = 12

/** The mountain with a guide on this trip, and the trip's forecast place there. */
export function hillOn(trip: Trip): { hill: HillPlace; spot: Spot } | null {
  for (const hill of HILLS) {
    const spot = trip.spots.find((s) => km(s, hill) <= CLOSE_KM)
    if (spot) return { hill, spot }
  }
  return null
}

/** The trip's days that start at the mountain, so there's time to ski it. */
export function hillDays(trip: Trip, hill: HillPlace): Day[] {
  return trip.days.filter((d) => {
    const first = dayStops(trip, d.date)[0]
    return !!first && km(first, hill) <= CLOSE_KM
  })
}
