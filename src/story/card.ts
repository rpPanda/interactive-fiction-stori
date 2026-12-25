// A title as the reader's pages hold it: plain data a client component may keep (lib/titles.ts). Server only, because a
// card's world carries the engine's address word for it.
import type { TitleCard } from "@/lib/titles";
import { TONES, type Tone } from "./terms";
import type { Title } from "./titles";

/** `picture` is the title's drawn cover (src/plates), when the page has looked for one. */
export function cardOf(t: Title, picture: TitleCard["picture"] = null): TitleCard {
  return {
    slug: t.slug,
    title: t.title,
    hook: t.hook,
    question: t.question,
    stakes: t.stakes,
    blurb: t.blurb,
    firstSentence: t.firstSentence,
    cast: t.cast,
    telling: t.tellingLine,
    viewpoints: t.telling.viewpoints.map((v) => ({ name: v.name, about: v.about })),
    world: { id: t.world.id, name: t.world.name, slug: t.world.slug },
    book: t.book,
    author: t.author,
    rating: t.rating,
    genre: t.genre,
    cloth: t.cloth,
    tone: (TONES as readonly string[]).includes(t.defaults.tone) ? (t.defaults.tone as Tone) : "tense",
    canon: t.defaults.canon,
    length: t.length,
    chapters: t.chapters,
    picture,
  };
}
