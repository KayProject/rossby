import path from 'node:path'
import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
  turbopack: { root: path.join(import.meta.dirname, '..') },
  // With a hosted service set, this site's API is answered by it.
  async rewrites() {
    return { beforeFiles: process.env.ROSSBY_SERVICE_URL ? [{ source: '/api/:path*', destination: '/relay/:path*' }] : [], afterFiles: [], fallback: [] }
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ]
  },
}

export default nextConfig
