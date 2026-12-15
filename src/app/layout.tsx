import type { Metadata } from "next";
import Script from "next/script";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";
import CursorFX from "@/components/CursorFX";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/** Display serif for landing headlines only (editorial contrast with the Geist UI). */
const displaySerif = Instrument_Serif({
  variable: "--font-display-serif",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
});

export const metadata: Metadata = {
  title: "PoolSpread: Know the price. Verify the trade.",
  description: "Compare Solana liquidity pools, inspect real trading quotes and discover when displayed price differences fail the execution test. Quotes only: no execution.",
};

/**
 * Legacy deep links (`/#<mint>`, used before the app moved to /app) are forwarded before hydration.
 * The hash never reaches the server, so this has to run in the browser.
 */
const LEGACY_FORWARD = `(function(){try{var h=location.hash.slice(1);if(location.pathname==="/"&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(h)){location.replace("/app#"+h);}}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${geistSans.variable} ${geistMono.variable} ${displaySerif.variable} antialiased`}
    >
      <body>
        <Script id="legacy-hash-forward" strategy="beforeInteractive">{LEGACY_FORWARD}</Script>
        <a href="#main" className="sr-only z-[100] rounded-md bg-ink px-4 py-2 text-sm font-medium text-surface focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to main content</a>
        {children}
        <CursorFX />
      </body>
    </html>
  );
}
