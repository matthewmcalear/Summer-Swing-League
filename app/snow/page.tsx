import { notFound } from 'next/navigation'
import { trips } from '@/lib/snow/config'
import SnowPage, { snowMetadata } from './SnowPage'

// The first trip in lib/snow/config.ts; the others are at /snow/<id>.
export const generateMetadata = () => snowMetadata(trips[0])

export default function Page() {
  if (!trips[0]) notFound()
  return <SnowPage trip={trips[0]} />
}
