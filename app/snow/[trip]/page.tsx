import { notFound } from 'next/navigation'
import { findTrip, trips } from '@/lib/snow/config'
import SnowPage, { snowMetadata } from '../SnowPage'

type Props = { params: Promise<{ trip: string }> }

export const generateStaticParams = () => trips.map((t) => ({ trip: t.id }))

export async function generateMetadata({ params }: Props) {
  return snowMetadata(findTrip((await params).trip))
}

export default async function Page({ params }: Props) {
  const trip = findTrip((await params).trip)
  if (!trip) notFound()
  return <SnowPage trip={trip} />
}
