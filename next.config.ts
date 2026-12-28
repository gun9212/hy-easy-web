import type { NextConfig } from "next";

const config: NextConfig = {
  outputFileTracingRoot: process.cwd(),
  turbopack: { root: process.cwd() },
  poweredByHeader: false,
  // Rewrites light-dark(), which every colour uses, for browsers without it (Safari before 17.5): without a background
  // the detail and the menus lay over the list, unreadable. `next dev` (Turbopack) always does this, so only a
  // production build showed it.
  experimental: { useLightningcss: true },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      {
        source: "/fonts/:path*",
        headers: [
          // Font files never change under the same name (pretendard 1.3.9); cache them for a year.
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      {
        source: "/brand/:path*",
        headers: [
          // Brand files change only with a deploy; a day of caching keeps them off the network on every page load.
          { key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" },
        ],
      },
    ];
  },
};
export default config;
