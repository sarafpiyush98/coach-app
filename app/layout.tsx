import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { ServiceWorkerRegistration } from "@/components/ServiceWorkerRegistration";
import { NativeRuntimeBridge } from "@/components/NativeRuntimeBridge";
import { ThemeController } from "@/components/ThemeController";
import { BottomNav } from "@/components/BottomNav";
import { SystemFxOverlay } from "@/components/ui/system-fx";
import { SystemToastContainer } from "@/components/ui/system-toast";
import "./globals.css";

const inter = localFont({
  src: "./fonts/inter-latin.woff2",
  weight: "400 700",
  variable: "--font-geist-sans",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin.woff2",
  weight: "400 700",
  variable: "--font-geist-mono",
  display: "swap",
});

const rajdhani = localFont({
  src: [
    { path: "./fonts/rajdhani-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/rajdhani-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/rajdhani-700.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-rajdhani",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL || "https://coach-app-bice.vercel.app"
  ),
  title: "THE SYSTEM · MONARCH",
  description: "Solo Leveling strength, OMAD cut & dungeon boss raid tracker.",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/favicon.ico?v=2" },
      { url: "/icon-192.png?v=2", sizes: "192x192", type: "image/png" },
      { url: "/icon.svg?v=2", type: "image/svg+xml" },
    ],
    apple: [{ url: "/apple-touch-icon.png?v=2", sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    title: "THE SYSTEM · MONARCH",
    description: "Solo Leveling strength, OMAD cut & dungeon boss raid tracker.",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "Monarch System Crest" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "THE SYSTEM · MONARCH",
    description: "Solo Leveling strength, OMAD cut & dungeon boss raid tracker.",
    images: ["/og-image.png"],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "MONARCH",
  },
};

export const viewport: Viewport = {
  themeColor: "#04070f",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-monarch-theme="monarch_cyan"
      className={`dark h-full antialiased ${inter.variable} ${jetbrainsMono.variable} ${rajdhani.variable}`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <ThemeController />
        <ServiceWorkerRegistration />
        <NativeRuntimeBridge />
        <SystemFxOverlay />
        <SystemToastContainer />
        <main className="flex-1 w-full overflow-x-hidden pb-20">{children}</main>
        <BottomNav />
      </body>
    </html>
  );
}
