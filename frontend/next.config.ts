import type { NextConfig } from "next";

function getSseOrigin(): string {
  const raw = process.env.NEXT_PUBLIC_SSE_BASE_URL?.trim();
  if (!raw) return "";
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
}

const sseOrigin = getSseOrigin();
const connectSrc = sseOrigin ? `'self' ${sseOrigin}` : "'self'";

const nextConfig: NextConfig = {
  /* config options here */
  poweredByHeader: false,
  allowedDevOrigins: ["192.168.1.133"],
  cacheComponents: true,
  partialPrefetching: true,
  devIndicators: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
          // Omit 'sha256-...' hashes alongside 'unsafe-inline': CSP3 ignores
          // 'unsafe-inline' when any hash is present, which breaks Next.js 16
          // App Router inline hydration scripts under cacheComponents: true.
          {
            key: "Content-Security-Policy",
            value: `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' https://i.scdn.co data: blob:; media-src 'self' https://*.dzcdn.net; font-src 'self'; style-src 'self' 'unsafe-inline'; connect-src ${connectSrc}; script-src 'self' 'unsafe-inline'`,
          },
        ],
      },
    ];
  },
  images: {
    qualities: [75, 90, 95],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "i.scdn.co",
        pathname: "/image/**",
      },
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
