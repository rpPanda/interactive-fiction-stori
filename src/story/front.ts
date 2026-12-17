// What the signed-out front page reads: the same titles as the shelf, with their pictures, the first of them whose opening a visitor
// with no account may read, and up to three of the listed worlds, each with a picture from one of its own titles when it has one.
// Server only; no model is called and nothing is begun.
import type { Db } from "@/src/db";
import { GENRES } from "@/lib/catalogue";
import { coverOf, sourceLine } from "@/lib/titles";
import type { LandingCover, LandingPreview, LandingWorld } from "@/components/Landing";
import { signupOpen } from "@/src/auth/site";
import { platesFor } from "@/src/plates";
import type { Viewer } from "@/src/publishing/visibility";
import { cardOf } from "./card";
import { previewOf } from "./prepared";
import { readyWorldsWithTitles, titlesInWorld, tonightsTitles, type Title } from "./titles";

const WORLDS = 3;

/** No session, no privileges and no share keys: what the front page may show anyone. */
const VISITOR: Viewer = { readerId: null, isAdmin: false, linkKeys: [] };

export async function landingData(db: Db, now: Date): Promise<{ covers: LandingCover[]; worlds: LandingWorld[]; preview: LandingPreview | null; signUpOpen: boolean }> {
  const [tonight, listed] = await Promise.all([tonightsTitles(db, now), readyWorldsWithTitles(db)]);
  const plates = await platesFor(db, tonight);
  const covers = tonight.map((t) => {
    const card = cardOf(t, plates[t.slug]);
    return { title: coverOf(card), href: `/t/${card.slug}`, kind: `${GENRES[card.genre].label} · ${card.world.name}` };
  });
  const preview = firstPreview(db, tonight);

  const worlds: LandingWorld[] = [];
  for (const w of listed) {
    const own = await titlesInWorld(db, w.id);
    const own_plates = own.length ? await platesFor(db, own) : {};
    const plate = Object.values(own_plates).find((p) => p) ?? null;
    worlds.push({ name: w.name, from: sourceLine(w.name, w.book, w.author), about: w.setting ?? w.summary, picture: plate ? { src: plate.src, alt: plate.alt } : null });
  }
  // Worlds with a picture first, then the rest, three at most.
  worlds.sort((a, b) => Number(Boolean(b.picture)) - Number(Boolean(a.picture)));
  return { covers, worlds: worlds.slice(0, WORLDS), preview: await preview, signUpOpen: signupOpen() };
}

/**
 * The first of these titles, in the order they are shown, whose first chapter a visitor with no account may read (previewOf). Only
 * its slug and display title leave here: the chapter and the plan stay on the server. A title that is not readable, or whose check
 * throws, is skipped, and the front page still renders. The warning names no title and carries no error text.
 */
async function firstPreview(db: Db, titles: Title[]): Promise<LandingPreview | null> {
  for (const t of titles) {
    try {
      const preview = await previewOf(db, t.slug, VISITOR);
      if (preview) return { slug: preview.title.slug, title: preview.title.title };
    } catch {
      console.warn("front page: a title's preview could not be checked");
    }
  }
  return null;
}
