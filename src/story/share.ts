// What a shared sample says of its title to someone with no account: the metadata of its pages, its cover picture and the link
// a reader copies. Server only. Everything here asks as a visitor with no session (previewOf), so nothing depends on who is
// looking. The address is the configured site origin (BETTER_AUTH_URL, the one origin the site trusts), never a request's host.
import type { Metadata } from "next";
import type { Db } from "@/src/db";
import { firstSentence } from "@/lib/titles";
import { plateFor } from "@/src/plates";
import { parsePlateName, readPlate } from "@/src/plates/files";
import type { Viewer } from "@/src/publishing/visibility";
import { previewOf } from "./prepared";
import { worldLine, type Title } from "./titles";

const PUBLIC_VIEWER: Viewer = { readerId: null, isAdmin: false, linkKeys: [] };

/** The site's own address, from BETTER_AUTH_URL; null when it is unset or is not a web address. */
export function publicOrigin(): string | null {
  try {
    const url = new URL(process.env.BETTER_AUTH_URL ?? "");
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
}

/** The title a visitor with no account may sample (its first chapter is readable to them), or null for any other title or a failed check. */
export async function sharedSample(db: Db, slug: string): Promise<Title | null> {
  try {
    return (await previewOf(db, slug, PUBLIC_VIEWER))?.title ?? null;
  } catch {
    return null;
  }
}

/**
 * The metadata of a sample's page (`page` is "" for the back cover, "/first" for the first chapter): its title, its world line and
 * absolute addresses for the page and its cover. A title that is not shared, and a site without a configured origin, get `generic`.
 */
export async function sampleMetadata(db: Db, slug: string, page: string, generic: Metadata): Promise<Metadata> {
  const origin = publicOrigin();
  const title = origin ? await sharedSample(db, slug) : null;
  if (!origin || !title) return generic;
  const url = `${origin}/t/${title.slug}${page}`;
  const image = `${origin}/t/${title.slug}/cover.png`;
  const line = await worldLine(db, title.world.id);
  const description = line ? firstSentence(line) : undefined;
  return {
    title: title.title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title: title.title,
      description,
      url,
      siteName: "ifstori",
      type: "website",
      images: [{ url: image, width: 1200, height: 630, alt: `The cover of ${title.title}` }],
    },
    twitter: { card: "summary_large_image", title: title.title, description, images: [image] },
  };
}

/** The title's drawn picture as bytes, read from the store the /plates route serves; null when it has none, or it cannot be read. */
export async function pictureOf(db: Db, title: Title): Promise<Uint8Array | null> {
  try {
    const plate = await plateFor(db, title);
    if (!plate) return null;
    const [, , worldId, file] = new URL(plate.src, "http://plates.invalid").pathname.split("/");
    const named = parsePlateName(file ?? "");
    return named?.ext === "webp" && worldId ? await readPlate(worldId, named.place, undefined, named.style, named.kind) : null;
  } catch {
    return null;
  }
}
