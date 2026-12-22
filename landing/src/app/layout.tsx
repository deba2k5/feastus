import type { Metadata, Viewport } from "next";
import { Fraunces, JetBrains_Mono } from "next/font/google";
import SmoothScroll from "../components/SmoothScroll";
import "./globals.css";

// Variable soft serif with a true thin (100) to black axis, plus softness and optical size.
const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], axes: ["SOFT", "opsz"], display: "swap" });
const mono = JetBrains_Mono({ variable: "--font-mono-face", subsets: ["latin"], weight: ["400", "500"], display: "swap" });

export const metadata: Metadata = {
  title: "MealProof — feed every guest, waste nothing",
  description: "MealProof plans event food from RSVPs, prices it live, serves it with a four-digit pass and shows sponsors exactly where the money went.",
};
export const viewport: Viewport = { themeColor: "#16171f" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${fraunces.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        {/* Mark JS early so split letters start hidden instead of flashing solid. */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      </head>
      <body>
        <SmoothScroll>{children}</SmoothScroll>
      </body>
    </html>
  );
}
