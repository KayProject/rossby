import type { Metadata, Viewport } from 'next'
import { Inter, Newsreader } from 'next/font/google'
import { Announcer } from '@/components/app/Announcer'
import { FocusKeeper } from '@/components/app/FocusKeeper'
import { CookieNotice } from '@/components/site/CookieNotice'
import './globals.css'

// Downloaded at build time and served from our own domain.
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' })
const newsreader = Newsreader({ subsets: ['latin'], variable: '--font-newsreader', display: 'swap', style: ['normal', 'italic'] })

const description = 'Rossby returns or credits Stellar payments that arrive without a customer number.'
const share = { url: '/og.png', width: 1200, height: 630, alt: 'Rossby' }

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'http://127.0.0.1:4320'),
  title: { default: 'Rossby', template: '%s | Rossby' },
  description,
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-icon.png',
  },
  openGraph: { title: 'Rossby', description, images: [share], type: 'website', siteName: 'Rossby' },
  twitter: { card: 'summary_large_image', title: 'Rossby', description, images: [share] },
}

export const viewport: Viewport = {
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f4f4f1' },
    { media: '(prefers-color-scheme: dark)', color: '#111112' },
  ],
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${newsreader.variable}`} data-scroll-behavior="smooth">
      <body>
        {children}
        <CookieNotice />
        <FocusKeeper />
        <Announcer />
      </body>
    </html>
  )
}
