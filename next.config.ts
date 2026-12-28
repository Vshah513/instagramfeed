import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every screen here is private and per-person, so nothing is cached at build time.
  serverExternalPackages: ["@electric-sql/pglite", "sharp"],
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
