// What the signed-out front page reads: the same titles as the shelf, with their pictures, the first of them whose opening a visitor
// with no account may read and the choices that chapter ends on, and the sample stories that open the page while discovery is on (src/story/discovery.ts). Server only; no model is called and nothing
// is begun.
import type { Db } from "@/src/db";
import { GENRES } from "@/lib/catalogue";
import { coverOf, lengthNote } from "@/lib/titles";
import type { CoverTitle } from "@/components/Cover";
import type { LandingCover, LandingPreview } from "@/components/Landing";
import { signupOpen } from "@/src/auth/site";
import { platesFor, type Plate } from "@/src/plates";
import type { Viewer } from "@/src/publishing/visibility";
import { cardOf } from "./card";
import { indexableTitles } from "./discovery";
import { preparedFirstChoices, previewOf, type FirstChoice } from "./prepared";
import { listedTitles, tonightsTitles, type Title } from "./titles";

const START_GROUP = 3;

/** No session, no privileges and no share keys: what the front page may show anyone. */
const VISITOR: Viewer = { readerId: null, isAdmin: false, linkKeys: [] };

export async function landingData(
  db: Db,
  now: Date,
): Promise<{ lead: (CoverTitle & { world: string }) | null; choices: FirstChoice[]; covers: LandingCover[]; preview: LandingPreview | null; signUpOpen: boolean; picks: LandingCover[] }> {
  // One read of the shelf and its pictures serves every part of the page.
  const shelf = await listedTitles(db);
  const [tonight, plates] = await Promise.all([tonightsTitles(db, now, shelf), platesFor(db, shelf)]);
  const { picks, covers } = await startGroup(db, tonight.map((t) => shelfCover(t, plates)), shelf, plates);
  // The first screen is the cover of the title its button opens, so one with a picture is tried first.
  const pictured = tonight.toSorted((a, b) => Number(Boolean(plates[b.slug])) - Number(Boolean(plates[a.slug])));
  const preview = await firstPreview(db, pictured);
  const leads = pictured.find((t) => t.slug === preview?.slug) ?? pictured[0];

  const choices = preview && leads?.slug === preview.slug ? await preparedFirstChoices(db, leads.planId) : [];
  return { lead: leads ? { ...shelfCover(leads, plates).title, world: leads.world.name } : null, choices, covers, preview, signUpOpen: signupOpen(), picks };
}

/**
 * The "Start with these stories" group: the first sample stories that search engines may list (indexableTitles), up to three. Each is
 * taken off the shelf below, so no title shows twice on the front page. Nothing while discovery is off, and nothing when that would
 * leave the shelf empty.
 */
async function startGroup(db: Db, tonight: LandingCover[], shelf: Title[], plates: Record<string, Plate | null>): Promise<{ picks: LandingCover[]; covers: LandingCover[] }> {
  const samples = await indexableTitles(db, { most: START_GROUP, shelf });
  const hrefs = new Set(samples.map((t) => `/t/${t.slug}`));
  const covers = tonight.filter((c) => !hrefs.has(c.href));
  if (!samples.length || !covers.length) return { picks: [], covers: tonight };
  return { picks: samples.map((t) => shelfCover(t, plates)), covers };
}

/** A title as the front page shows it: its cover, its back-cover address, and its genre and world line. */
function shelfCover(t: Title, plates: Record<string, Plate | null>): LandingCover {
  const card = cardOf(t, plates[t.slug]);
  return { title: coverOf(card), href: `/t/${card.slug}`, kind: `${GENRES[card.genre].label} · ${card.world.name}`, note: lengthNote(card.length, card.chapters) };
}

/**
 * The first of these titles, in the order given, whose first chapter a visitor with no account may read (previewOf). Only
 * its slug and display title leave here: the chapter and the plan stay on the server. A title that is not readable, or whose check
 * throws, is skipped, and the front page still renders. The warning names no title and carries no error text.
 */
async function firstPreview(db: Db, titles: Title[]): Promise<LandingPreview | null> {
  for (const t of titles) {
    try {
      const preview = await previewOf(db, t.slug, VISITOR, t);
      if (preview) return { slug: preview.title.slug, title: preview.title.title };
    } catch {
      console.warn("front page: a title's preview could not be checked");
    }
  }
  return null;
}
