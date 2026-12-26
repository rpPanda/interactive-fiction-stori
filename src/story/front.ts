// What the signed-out front page reads: tonight's titles as people to be, the first of them one whose opening chapter a visitor with no
// account may read, and the choices that chapter ends on. While discovery is on, the sample stories search engines may list come first
// (src/story/discovery.ts). Server only; no model is called and nothing is begun.
import type { Db } from "@/src/db";
import type { Person } from "@/lib/titles";
import { signupOpen } from "@/src/auth/site";
import { platesFor } from "@/src/plates";
import type { Viewer } from "@/src/publishing/visibility";
import { personOf } from "./card";
import { indexableTitles } from "./discovery";
import { preparedFirstChoices, previewOf, type FirstChoice } from "./prepared";
import { listedTitles, tonightsTitles, type Title } from "./titles";

/** How many people the front page offers to be, the one it opens on among them: few enough to take in at a glance. */
export const PEOPLE = 5;
const SAMPLES = 3;

/** No session, no privileges and no share keys: what the front page may show anyone. */
const VISITOR: Viewer = { readerId: null, isAdmin: false, linkKeys: [] };

export async function landingData(db: Db, now: Date): Promise<{ people: Person[]; choices: FirstChoice[]; signUpOpen: boolean }> {
  // One read of the shelf and its pictures serves every part of the page.
  const shelf = await listedTitles(db);
  const [tonight, plates, samples] = await Promise.all([tonightsTitles(db, now, shelf), platesFor(db, shelf), indexableTitles(db, { most: SAMPLES, shelf })]);
  const sampled = new Set(samples.map((t) => t.slug));
  const ordered = [...samples, ...tonight.filter((t) => !sampled.has(t.slug))];
  // The page opens as the title its button reads, so one with a picture is tried first.
  const pictured = ordered.toSorted((a, b) => Number(Boolean(plates[b.slug])) - Number(Boolean(plates[a.slug])));
  const lead = await firstReadable(db, pictured);
  const others = ordered.filter((t) => t !== lead).map((t) => personOf(t, plates[t.slug], t.you ? `/t/${t.slug}/first` : undefined));
  return {
    people: [...(lead ? [personOf(lead, plates[lead.slug], `/t/${lead.slug}/first`)] : []), ...others].slice(0, PEOPLE),
    choices: lead ? await preparedFirstChoices(db, lead.planId) : [],
    signUpOpen: signupOpen(),
  };
}

/**
 * The first of these titles, in the order given, whose first chapter a visitor with no account may read (previewOf). A title that is
 * not readable, or whose check throws, is skipped, and the front page still renders. The warning names no title and carries no error text.
 */
async function firstReadable(db: Db, titles: Title[]): Promise<Title | null> {
  for (const t of titles) {
    try {
      if (await previewOf(db, t.slug, VISITOR, t)) return t;
    } catch {
      console.warn("front page: a title's preview could not be checked");
    }
  }
  return null;
}
