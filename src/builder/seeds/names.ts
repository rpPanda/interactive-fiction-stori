// Who a seed's premise names, read by code: the world's characters it mentions, and titled names (Mr, Miss, Captain…) that
// are no one's in the world, which a premise may not invent.
import type { WorldState } from "@/src/world/reducer";

const TITLED = /\b(?:Mr|Mrs|Miss|Ms|Dr|Sir|Lady|Lord|Captain|Colonel|Major|Inspector|Reverend|Professor|Uncle|Aunt)\.?\s+\p{Lu}[\p{L}'’-]+/gu;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Active characters named in the text by their name or an alias of three letters or more, and titled names that match none of them. */
export function namesIn(state: Pick<WorldState, "entities">, text: string): { known: string[]; unknown: string[] } {
  const people = Object.values(state.entities).filter((e) => e.status === "active" && e.kind === "character");
  const known = people.filter((e) => [e.name, ...e.aliases].some((n) => n.length >= 3 && new RegExp(`(?<![\\p{L}\\p{N}])${esc(n)}(?![\\p{L}\\p{N}])`, "u").test(text))).map((e) => e.id);
  const forms = people.flatMap((e) => [e.name, ...e.aliases]);
  const unknown = (text.match(TITLED) ?? []).filter((titled) => {
    const surname = titled.trim().split(/\s+/).at(-1)!;
    return !forms.some((f) => f.split(/\s+/).includes(surname));
  });
  return { known: [...new Set(known)], unknown: [...new Set(unknown)] };
}
