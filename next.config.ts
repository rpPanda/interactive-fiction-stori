import type { NextConfig } from "next";
import { allTitles } from "./lib/catalogue";

const sampleSlugs = allTitles().map((t) => t.slug).join("|");

const nextConfig: NextConfig = {
  /* config options here */
  allowedDevOrigins: ["127.0.0.1"], // WALK-TEMP: remove
  cacheComponents: true,
  partialPrefetching: true,
  // A book is uploaded through a server action: the largest file we read (5 MB) and the form around it.
  experimental: { serverActions: { bodySizeLimit: "5.5mb" } },
  images: {
    // Drawn place pictures carry a version in their query (?v=, which changes whenever the picture or its rating does);
    // search is matched whole, so those paths take any query. Everything else is unversioned.
    localPatterns: [{ pathname: "/plates/*/*.webp" }, { pathname: "/**", search: "" }],
  },
  async redirects() {
    // The synthetic titles live under /samples; their old addresses, with any query, land there.
    return [{ source: `/t/:slug(${sampleSlugs})/:path*`, destination: "/samples/:slug/:path*", permanent: false }];
  },
};

export default nextConfig;
