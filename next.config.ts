import type { NextConfig } from "next";
import { allTitles } from "./lib/catalogue";

const sampleSlugs = allTitles().map((t) => t.slug).join("|");

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  images: {
    // Drawn place pictures carry the rating they were drawn under as a version (?r=); everything else is unversioned.
    localPatterns: [
      { pathname: "/plates/*/*.webp", search: "?r=everyone" },
      { pathname: "/plates/*/*.webp", search: "?r=teens" },
      { pathname: "/plates/*/*.webp", search: "?r=adults" },
      { pathname: "/**", search: "" },
    ],
  },
  async redirects() {
    // The synthetic titles live under /samples; their old addresses, with any query, land there.
    return [{ source: `/t/:slug(${sampleSlugs})/:path*`, destination: "/samples/:slug/:path*", permanent: false }];
  },
};

export default nextConfig;
