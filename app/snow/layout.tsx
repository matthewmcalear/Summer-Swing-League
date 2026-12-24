import type { Metadata, Viewport } from 'next'
import { Barlow, Barlow_Condensed } from 'next/font/google'
import './snow.css'

// Snow: the public snow outlook for the ski trips. No login, no names or bookings.
// It only lives on this domain; the league's nav, bottom nav and footer are hidden here.

const body = Barlow({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-snow', display: 'swap' })
const display = Barlow_Condensed({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-snow-display', display: 'swap' })

export const metadata: Metadata = {
  title: 'Snow forecast',
  robots: { index: false, follow: false },
  manifest: null,
  icons: { apple: '/ski/icon-180.png' },
  appleWebApp: { title: 'Snow', statusBarStyle: 'black-translucent' },
}

export const viewport: Viewport = { themeColor: '#12344d', viewportFit: 'cover' }

export default function SnowLayout({ children }: { children: React.ReactNode }) {
  return <div className={`snow ${body.variable} ${display.variable}`}>{children}</div>
}
