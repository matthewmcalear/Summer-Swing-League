import type { Metadata, Viewport } from 'next'
import { Barlow, Barlow_Condensed } from 'next/font/google'
import './ski.css'

// Ski: private trip plans and mountain forecasts. It only lives on this domain;
// the league's nav, bottom nav and footer are hidden here.

const body = Barlow({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-ski', display: 'swap' })
const display = Barlow_Condensed({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-ski-display', display: 'swap' })

export const metadata: Metadata = {
  title: 'Ski',
  description: 'Ski trips and mountain weather.',
  robots: { index: false, follow: false },
  manifest: '/ski/manifest.webmanifest',
  icons: { apple: '/ski/icon-180.png' },
  appleWebApp: { title: 'Ski', statusBarStyle: 'black-translucent' },
}

export const viewport: Viewport = {
  themeColor: '#12344d',
  viewportFit: 'cover',
}

export default function SkiLayout({ children }: { children: React.ReactNode }) {
  return <div className={`ski ${body.variable} ${display.variable}`}>{children}</div>
}
