import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

// Read-only: the prerendered shells are served from the build's static assets, nothing is revalidated or written at runtime.
export default defineCloudflareConfig({ incrementalCache: staticAssetsIncrementalCache });
