// What the showrunner reads of a story that has been played, for an act planned at an act break (E5): the reader's path so far, the ledger of
// the threads, what the chapters recorded, and the choices offered at the break. Rebuilt from the story's state each time, as data: every
// string that a model or the book wrote is made safe to put in a tag (asData), and each text is capped.
import { actIndexOf, breakActions } from "../plan-acts";
import type { StoryPlan } from "../plan";
import { currentFacts, type StoryState } from "../state";
import { asData } from "../untrusted";

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const data = (value: unknown, max = 6_000) => asData(clip(JSON.stringify(value), max));

/** What the reader has done so far: the choices they made, in order, what they found and set and paid, how people stand, and the chapter they have come to. */
export function readerPathText(state: StoryState): string {
  const plan = state.plan!;
  const chosen = state.chosen.map((c) => {
    const a = plan.actions.find((x) => x.key === c.action);
    return { after: c.after, key: c.action, label: a?.label ?? c.action, kind: a?.kind ?? null, finds: a?.effects.reveals ?? [], sets: a?.effects.flags ?? [], costs: Boolean(a?.effects.cost), brings: a?.present ?? [] };
  });
  const standings = state.standings.slice(-12).map((s) => `${s.from}>${s.toward}:${s.axis}=${s.word}`);
  return `<reader_path>\n${data({ comingTo: { chapter: state.chapter, act: plan.spine ? actIndexOf(plan.spine, state.chapter) + 1 : null }, chosen, found: state.reveals, flags: state.flags, costsPaid: chosen.filter((c) => c.costs).length, standings })}\n</reader_path>`;
}

/** The ledger of the story's threads: which are open and which closed, and which gates have opened. */
export function ledgerText(state: StoryState): string {
  const plan = state.plan!;
  const spine = plan.spine!;
  const acts = spine.acts.map((a, i) => ({ act: i + 1, title: a.title, chapters: `${a.from} to ${a.to}`, opens: a.opens, closes: a.closes, planned: a.detail !== null }));
  return `<ledger>\n${data({ open: state.ledger?.open ?? [], closed: state.ledger?.closed ?? [], gatesOpened: state.ledger?.gates ?? [], acts, rule: "in the last act no thread may open, and every thread still open closes in it" })}\n</ledger>`;
}

const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}']{3,}/gu) ?? []);

/** The facts the chapters recorded and that are still true, most like the query first (or the latest, with none), as the story's own words and where they come from. */
export function recallText(state: StoryState, query?: string): string {
  const want = words(query ?? "");
  const facts = currentFacts(state)
    .map((f) => ({ f, score: [...words(`${f.subject} ${f.text}`)].filter((w) => want.has(w)).length }))
    .sort((a, b) => b.score - a.score || b.f.chapter - a.f.chapter)
    .slice(0, 12)
    .map(({ f }) => ({ id: f.id, chapter: f.chapter, subject: f.subject, kind: f.kind, text: f.text, knownToProtagonist: f.knownToProtagonist, claimedBy: f.says ?? null, holder: f.holder }));
  return `<recalled_facts>\n${data(facts.length ? facts : "nothing has been recorded that matches")}\n</recalled_facts>`;
}

/** The choices the reader will be offered at the break before an act (from 2), each with how it opens the act as it stands (the part planner's guess, which the act's plan replaces). */
export function breaksText(plan: StoryPlan, act: number): string {
  const rows = breakActions(plan, act - 2).map((a) => ({ key: a.key, kind: a.kind, label: a.label, finds: a.effects.reveals, costs: Boolean(a.effects.cost), openingNow: { outcome: a.outcome, place: a.place, present: a.present } }));
  return `<break_choices>\n${data(rows)}\n</break_choices>`;
}
