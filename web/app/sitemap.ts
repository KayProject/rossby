import type { MetadataRoute } from 'next'

const site = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://127.0.0.1:4320'
const pages = ['/', '/claim', '/operator', '/invoices', '/custodian', '/legal/terms', '/legal/privacy', '/legal/cookies']

export default function sitemap(): MetadataRoute.Sitemap {
  return pages.map((path) => ({ url: new URL(path, site).href }))
}
