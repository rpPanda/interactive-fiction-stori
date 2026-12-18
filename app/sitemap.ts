import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { sitemapFor } from "@/src/story/discovery";
import { storyDb } from "@/src/story/service";

/** Per request, so the switch, the authors' choices and the samples' availability are read now, not at build. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  return sitemapFor(storyDb());
}
