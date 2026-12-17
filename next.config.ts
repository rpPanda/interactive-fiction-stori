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
    // The only local paths the optimizer serves: drawn place pictures (versioned by a query, which changes whenever the picture or
    // its rating does, so any query is taken), and the sample pictures, unversioned. The optimizer keeps what it makes for at least
    // four hours and sends it as public, so nothing else may reach it: a cover (/t/<slug>/cover.png) stops being served when its
    // title is withdrawn, and an optimised copy would outlive that.
    localPatterns: [{ pathname: "/plates/*/*.webp" }, { pathname: "/plates/*.webp", search: "" }, { pathname: "/covers/*.webp", search: "" }],
  },
  async redirects() {
    // The synthetic titles live under /samples; their old addresses, with any query, land there.
    return [{ source: `/t/:slug(${sampleSlugs})/:path*`, destination: "/samples/:slug/:path*", permanent: false }];
  },
};

export default nextConfig;
