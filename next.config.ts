import type { NextConfig } from "next";
import { allTitles } from "./lib/catalogue";

const sampleSlugs = allTitles().map((t) => t.slug).join("|");

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  async redirects() {
    // The synthetic titles live under /samples; their old addresses, with any query, land there.
    return [{ source: `/t/:slug(${sampleSlugs})/:path*`, destination: "/samples/:slug/:path*", permanent: false }];
  },
};

export default nextConfig;
