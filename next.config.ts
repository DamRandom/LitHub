/** @type {import('next').NextConfig} */

const nextConfig = {
  async headers() {
    return [
      {
        // Unversioned public catalog assets: short fresh window + SWR revalidation (never `immutable`)
        source: '/catalog/defaults/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=86400, stale-while-revalidate=604800',
          },
        ],
      },
      {
        // Unversioned PWA icons: short fresh window + SWR revalidation (never `immutable`)
        source: '/icons/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=86400, stale-while-revalidate=604800',
          },
        ],
      },
    ]
  },
}

module.exports = nextConfig
