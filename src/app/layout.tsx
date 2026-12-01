import type { Metadata, Viewport } from "next";
import { Jost, Cormorant_Garamond, Geist_Mono } from "next/font/google";
import "./globals.css";

const jost = Jost({ subsets: ["latin"], weight: ["300", "400", "500", "600"], variable: "--font-jost" });
const cormorant = Cormorant_Garamond({ subsets: ["latin"], weight: ["300", "400", "500", "600"], style: ["normal", "italic"], variable: "--font-cormorant" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });

export const metadata: Metadata = {
  title: "Salt Air Cleaning FieldCRM",
  description: "Field service management and marketing automation for Salt Air Cleaning",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    // "black-translucent" lets the iOS status bar float over page content as
    // a frosted/semi-transparent overlay — on a solid navy header that reads
    // as a blurry strip across the top. "black" gives a plain opaque status
    // bar instead, so the navy underneath stays crisp.
    statusBarStyle: "black",
    title: "Salt Air FieldCRM",
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Pinch-zoom stays enabled so users can zoom in/out to see a whole screen.
  themeColor: "#76A58F",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full">
      <head>
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="apple-touch-icon" sizes="180x180" href="/icons/icon-180.png" />
        <link rel="apple-touch-icon" sizes="192x192" href="/icons/icon-192.png" />
        <link rel="apple-touch-icon" sizes="512x512" href="/icons/icon-512.png" />
      </head>
      <body className={`${jost.variable} ${cormorant.variable} ${geistMono.variable} bg-[#F5F0EB] text-[#1C2A35] antialiased h-full`}>
        {children}
      </body>
    </html>
  );
}
