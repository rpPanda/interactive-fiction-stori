import type { NextConfig } from "next";
import { allTitles } from "./lib/catalogue";

const sampleSlugs = allTitles().map((t) => t.slug).join("|");

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // A book is uploaded through a server action: the largest file we read (5 MB) and the form around it.
  experimental: { serverActions: { bodySizeLimit: "5.5mb" } },
  images: {
    // Only generated plates and versioned public story art are safe for the optimizer's public, four-hour cache. Never admit a
    // title cover (/t/<slug>/cover.png), which stops being served when its title is withdrawn.
    localPatterns: [{ pathname: "/plates/*/*.webp" }, { pathname: "/story-art/*/*.webp", search: "" }],
  },
  async redirects() {
    // The synthetic titles live under /samples; their old addresses, with any query, land there.
    return [{ source: `/t/:slug(${sampleSlugs})/:path*`, destination: "/samples/:slug/:path*", permanent: false }];
  },
};

export default nextConfig;
