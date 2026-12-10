// How a bot picks among the choices a chapter offers: from a policy list while it lasts, else at random from a seed, so a
// run can be repeated.

/** A small seeded generator (mulberry32): the same seed gives the same picks. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One bot's seed, from the run's seed and its index, so bots differ and a run repeats. */
export const botSeed = (seed: number, index: number) => (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(index + 1, 0xc2b2ae35)) >>> 0;

/**
 * The choice to make. A policy entry is "first", "last", "random", a 1-based position, or words of a choice's id or label;
 * an entry that matches nothing, or no entry, is a random pick.
 */
export function pick<C extends { id: string; label: string }>(choices: C[], entry: string | undefined, random: () => number): C {
  const at = (i: number) => choices[Math.min(Math.max(i, 0), choices.length - 1)];
  const randomly = () => at(Math.floor(random() * choices.length));
  const word = entry?.trim().toLowerCase();
  if (!word || word === "random") return randomly();
  if (word === "first") return at(0);
  if (word === "last") return at(choices.length - 1);
  if (/^\d+$/.test(word)) return at(Number(word) - 1);
  return choices.find((c) => c.id.toLowerCase() === word || c.label.toLowerCase().includes(word)) ?? randomly();
}
