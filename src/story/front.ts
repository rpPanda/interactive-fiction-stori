// What the signed-out front page reads: the same three titles as the shelf, with their pictures, and up to three of the
// listed worlds, each with a picture from one of its own titles when it has one. Server only; no model is called.
import type { Db } from "@/src/db";
import { GENRES } from "@/lib/catalogue";
import { coverOf, sourceLine } from "@/lib/titles";
import type { LandingCover, LandingWorld } from "@/components/Landing";
import { platesFor } from "@/src/plates";
import { cardOf } from "./card";
import { readyWorldsWithTitles, titlesInWorld, tonightsTitles } from "./titles";

const WORLDS = 3;

export async function landingData(db: Db, now: Date): Promise<{ covers: LandingCover[]; worlds: LandingWorld[] }> {
  const [tonight, listed] = await Promise.all([tonightsTitles(db, now), readyWorldsWithTitles(db)]);
  const plates = await platesFor(db, tonight);
  const covers = tonight.map((t) => {
    const card = cardOf(t, plates[t.slug]);
    return { title: coverOf(card), href: `/t/${card.slug}`, kind: `${GENRES[card.genre].label} · ${card.world.name}` };
  });

  const worlds: LandingWorld[] = [];
  for (const w of listed) {
    const own = await titlesInWorld(db, w.id);
    const own_plates = own.length ? await platesFor(db, own) : {};
    const plate = Object.values(own_plates).find((p) => p) ?? null;
    worlds.push({ name: w.name, from: sourceLine(w.name, w.book, w.author), about: w.setting ?? w.summary, picture: plate ? { src: plate.src, alt: plate.alt } : null });
  }
  // Worlds with a picture first, then the rest, three at most.
  worlds.sort((a, b) => Number(Boolean(b.picture)) - Number(Boolean(a.picture)));
  return { covers, worlds: worlds.slice(0, WORLDS) };
}
