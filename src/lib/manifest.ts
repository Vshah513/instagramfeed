import type { MetadataRoute } from "next";

export const manifestFor = (start: string): MetadataRoute.Manifest => ({
  id: start, name: "Proof", short_name: "Proof", description: "Plan a post and see it on your profile first.",
  start_url: start, scope: "/", display: "standalone", orientation: "portrait",
  background_color: "#f7f6f3", theme_color: "#f7f6f3",
  icons: [
    { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
});
