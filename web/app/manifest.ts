import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Rossby',
    short_name: 'Rossby',
    description: 'Return or credit payments that arrive without a customer number.',
    start_url: '/',
    display: 'standalone',
    background_color: '#f4f4f1',
    theme_color: '#a63a24',
    icons: [
      { src: '/icon.svg', type: 'image/svg+xml', sizes: 'any' },
      { src: '/icon-192.png', type: 'image/png', sizes: '192x192' },
      { src: '/icon-512.png', type: 'image/png', sizes: '512x512' },
    ],
  }
}
