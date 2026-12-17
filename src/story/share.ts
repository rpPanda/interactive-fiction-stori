// What a shared sample says of its title to someone with no account: the metadata of its pages, its cover picture and the link
// a reader copies. Server only. Everything here asks as a visitor with no session (previewOf), so nothing depends on who is
// looking. The address is the configured site origin (BETTER_AUTH_URL, the one origin the site trusts), never a request's host.
import type { Metadata } from "next";
import type { Db } from "@/src/db";
import { firstSentence } from "@/lib/titles";
import { plateFor } from "@/src/plates";
import { parsePlateName, readPlate } from "@/src/plates/files";
import { guestEditionStatus } from "@/src/publishing/guest-editions";
import type { Viewer } from "@/src/publishing/visibility";
import { editionOf } from "./edition";
import { previewOf } from "./prepared";
import { titlesInWorld, worldLine, type Title } from "./titles";

const PUBLIC_VIEWER: Viewer = { readerId: null, isAdmin: false, linkKeys: [] };

/** Bounds on the work a request does: a description's length, a cover picture's bytes, and its width and height. */
const DESCRIPTION_MAX = 200;
const PICTURE_BYTES = 2_000_000;
const PICTURE_SIDE = 2048;

/**
 * The characters the renderer draws from its bundled regular sans with no further file: printable ASCII, Latin-1 except U+00AD, and
 * the dashes and quotes listed. Any other character makes it fetch a font (Google Fonts) or an emoji image (jsDelivr), so a title is
 * cut to these before it is drawn. Checked character by character against the installed @vercel/og; tests/preview-pages.test.ts
 * draws the whole set and asserts no fetch.
 */
const DRAWN = /^[\x20-\x7e\u00a0-\u00ac\u00ae-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d]$/;

/** The text as the renderer can draw it: NFC-normalised, its drawable characters only, in one line, at most `max` long; "" when none is. */
export function drawable(text: string, max: number): string {
  return Array.from(text.normalize("NFC"))
    .filter((ch) => DRAWN.test(ch))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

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

/** The first public sample in this world, or null when a guest should return home instead. */
export async function publicSampleForWorld(db: Db, worldId: string): Promise<{ slug: string; worldName: string } | null> {
  try {
    for (const candidate of await titlesInWorld(db, worldId)) {
      const sample = await sharedSample(db, candidate.slug);
      if (sample) return { slug: sample.slug, worldName: sample.world.name };
    }
  } catch {
    return null;
  }
  return null;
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
  const description = line ? firstSentence(line).slice(0, DESCRIPTION_MAX) : undefined;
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

/** The brand's own cover as a static file (public/covers): every offered edition shares it, and it carries no title or story. */
export const EDITION_IMAGE = "/covers/ifstori-share.png";
const EDITION_DESCRIPTION = "A finished story from ifstori. What would you have done?";

/**
 * The metadata of an edition the owner offers to signed-out readers (G2): its approved title, a generic line and the brand's cover, at
 * its public address. Any other address, a site with no usable origin and a failed check get `generic`, unchanged.
 */
export async function editionMetadata(db: Db, publicId: string, generic: Metadata): Promise<Metadata> {
  const origin = publicOrigin();
  const title = origin ? await offeredTitle(db, publicId) : null;
  if (!origin || !title) return generic;
  const url = `${origin}/e/${publicId}`;
  const image = `${origin}${EDITION_IMAGE}`;
  return {
    title,
    description: EDITION_DESCRIPTION,
    openGraph: {
      title,
      description: EDITION_DESCRIPTION,
      url,
      siteName: "ifstori",
      type: "website",
      images: [{ url: image, width: 1200, height: 630, alt: "ifstori" }],
    },
    twitter: { card: "summary_large_image", title, description: EDITION_DESCRIPTION, images: [image] },
  };
}

/** The approved title of an edition offered to signed-out readers now (G2's check), or null for any other address or a failed check. */
async function offeredTitle(db: Db, publicId: string): Promise<string | null> {
  try {
    const offered = await guestEditionStatus(db, { publicId });
    if (!offered?.allowed) return null;
    return (await editionOf(db, offered.story.id, { passive: true }))?.title ?? null;
  } catch {
    return null;
  }
}

/** The title's drawn picture as bytes, read from the store the /plates route serves; null when it has none, cannot be read, or is too big to draw. */
export async function pictureOf(db: Db, title: Title): Promise<Uint8Array | null> {
  try {
    const plate = await plateFor(db, title);
    if (!plate) return null;
    const [, , worldId, file] = new URL(plate.src, "http://plates.invalid").pathname.split("/");
    const named = parsePlateName(file ?? "");
    const bytes = named?.ext === "webp" && worldId ? await readPlate(worldId, named.place, undefined, named.style, named.kind) : null;
    return bytes && pictureWithinLimits(bytes) ? bytes : null;
  } catch {
    return null;
  }
}

/** Whether a WebP is small enough to draw inside a request: at most PICTURE_BYTES, and no wider or taller than PICTURE_SIDE by its header. */
export function pictureWithinLimits(bytes: Uint8Array): boolean {
  if (bytes.byteLength > PICTURE_BYTES || bytes.byteLength < 30) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57454250) return false;
  const kind = String.fromCharCode(...bytes.subarray(12, 16));
  const lossyOrLossless = view.getUint32(21, true);
  const [width, height] =
    kind === "VP8 "
      ? [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff]
      : kind === "VP8L"
        ? [(lossyOrLossless & 0x3fff) + 1, ((lossyOrLossless >> 14) & 0x3fff) + 1]
        : kind === "VP8X"
          ? [1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)), 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16))]
          : [0, 0];
  return width > 0 && height > 0 && width <= PICTURE_SIDE && height <= PICTURE_SIDE;
}
