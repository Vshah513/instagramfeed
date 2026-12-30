import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every screen here is private and per-person, so nothing is cached at build time.
  serverExternalPackages: ["@electric-sql/pglite", "sharp", "ffmpeg-static"],
  // The video converter is a program rather than code, so it has to be named to be sent along.
  outputFileTracingIncludes: { "/api/photos/convert": ["./node_modules/ffmpeg-static/ffmpeg"] },
  // Keep the manifest link in the first HTML, where every phone looks for it.
  htmlLimitedBots: /.*/,
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  async headers() {
    return [
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
      {
        source: "/:path*",
        headers: [
          // Invite links carry a secret in the path, so never leak them as a referrer.
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
