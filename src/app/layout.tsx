import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import "@fortawesome/fontawesome-svg-core/styles.css";
import "@/lib/fa";
import "./tailwind.css";
import "./globals.css";
import "./goods.css";
import "./islandIdentity.css";

// Build 190: Geist, shadcn's own face, in place of the system font stack —
// clearer figures and a heavier regular weight at the small sizes the tiles use.
const geist = Geist({ subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "Anno 1800 Production Planner — shared-resource calculator",
  description:
    "Production calculator and session tracker for Anno 1800. Building counts, shared-resource savings, zero-waste layouts, population needs.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={geist.className}>{children}</body>
    </html>
  );
}
