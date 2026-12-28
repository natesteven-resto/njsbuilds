import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      { source: '/winterizations', destination: '/winterizations.html' },
      { source: '/pheasanthunt2026', destination: '/PheasantHunt2026' },
      { source: '/pheasanthunt', destination: '/PheasantHunt2026' },
    ]
  },
  async redirects() {
    return [
      // PropMan moved to its own site, renamed Rackrenter (Dec 2026).
      { source: '/propman', destination: 'https://rackrenter.com/', permanent: true },
      { source: '/propman/:path*', destination: 'https://rackrenter.com/:path*', permanent: true },
      { source: '/doorbooks', destination: 'https://rackrenter.com/', permanent: true },
      { source: '/rackrental', destination: 'https://rackrenter.com/', permanent: true },
      { source: '/rackrental/:path*', destination: 'https://rackrenter.com/:path*', permanent: true },
      { source: '/rackrenter', destination: 'https://rackrenter.com/', permanent: true },
      { source: '/rackrenter/:path*', destination: 'https://rackrenter.com/:path*', permanent: true },
      { source: '/doorbooks/:path*', destination: 'https://rackrenter.com/:path*', permanent: true },
    ]
  },
  async headers() {
    // Money pages hold personal finances: never cached, never framed, never indexed.
    const money = [
      { key: 'Cache-Control', value: 'private, no-store' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
    ]
    return [
      { source: '/money', headers: money },
      { source: '/money/:path*', headers: money },
      { source: '/api/money/:path*', headers: money },
    ]
  },
  serverExternalPackages: ['@react-pdf/renderer'],
  outputFileTracingIncludes: {
    '/api/filmroom/clips/*/download': ['./vendor/filmroom-ffmpeg/ffmpeg', './vendor/filmroom-ffmpeg/LICENSE.txt'],
  },
  // Native-process tracing can conservatively pick up unrelated repository assets.
  // These are build inputs/static assets, not files read by the download function.
  outputFileTracingExcludes: {
    '/api/filmroom/clips/*/download': [
      './public/**/*', './scripts/**/*', './docs/**/*', './supabase/**/*',
      './cloudflare/**/*', './src-tauri/**/*', './*.md', './*.sql',
      './*.tsbuildinfo', './.env*', './vendor/filmroom-ffmpeg/manifest.json',
    ],
  },

  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
      {
        protocol: 'https',
        hostname: 'videodelivery.net',
      },
      {
        protocol: 'https',
        hostname: 'imagedelivery.net',
      },
      {
        protocol: 'https',
        hostname: '*.r2.cloudflarestorage.com',
      },
    ],
  },
  // Note: bodyParser is configured per-route via export const config in Next.js App Router
}

export default nextConfig
