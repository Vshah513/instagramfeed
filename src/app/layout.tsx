import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

const general = localFont({ src: "../fonts/general-sans.woff2", weight: "200 700", variable: "--font-general", display: "swap" });

export const metadata: Metadata = {
  title: "Proof",
  description: "Plan a post and see it on your profile first.",
  applicationName: "Proof",
  appleWebApp: { capable: true, title: "Proof", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = {
  width: "device-width", initialScale: 1, viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f6f3" },
    { media: "(prefers-color-scheme: dark)", color: "#100f0d" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${general.variable} antialiased`} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
