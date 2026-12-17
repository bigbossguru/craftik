import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const API_DEV_ORIGIN = process.env.API_DEV_ORIGIN ?? "http://localhost:8000";

const base: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default function config(phase: string): NextConfig {
  if (phase === PHASE_DEVELOPMENT_SERVER) {
    // Same-origin API in development, so the owner cookie works without CORS.
    return {
      ...base,
      // The floating indicator covers bottom-left buttons on phone screens (and in e2e).
      devIndicators: false,
      async rewrites() {
        return [{ source: "/api/:path*", destination: `${API_DEV_ORIGIN}/api/:path*` }];
      },
    };
  }
  // Production: static files for Cloudflare Pages. Cache Components and Partial
  // Prefetching are not supported with static export.
  return { ...base, output: "export", images: { unoptimized: true } };
}
