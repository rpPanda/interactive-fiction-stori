import type { Metadata, Viewport } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import { LibrarySync } from "@/components/LibrarySync";
import "./globals.css";

const frame = Schibsted_Grotesk({
  subsets: ["latin"],
  variable: "--font-frame",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Edition of One", template: "%s · Edition of One" },
  description: "A book that reacts to you. Every story is printed once, for one reader.",
};

export const viewport: Viewport = {
  themeColor: "#c6c8c3",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-GB" className={frame.variable}>
      <body>
        <LibrarySync />
        {children}
      </body>
    </html>
  );
}
