import type { NextConfig } from "next";

/**
 * Next.js configuration.
 *
 * The only non-default thing here is the Tailwind v4 rule for Turbopack:
 * Next 16 compiles with Turbopack by default, so Tailwind's CSS has to be
 * registered as a loader. Everything else is Next's defaults on purpose —
 * fewer moving parts while we build.
 */
const nextConfig: NextConfig = {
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
