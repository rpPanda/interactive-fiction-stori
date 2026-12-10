// What the showrunner reads of the story it is planning a part of, rebuilt from the plan as it stands (the spine and the parts
// planned so far) each time: the earlier parts in summary, the ledger of the story's threads, and who is on stage. Plain data
// for a model, so every string that came from a model or the book is made safe to put in a tag (asData), and each text is capped.
import type { Db } from "@/src/db";
import { describeChange, loadReaderOperations, readerSnapshot } from "@/src/world/reader-world";
import { castPolicyOf } from "../cast-policy";
import { leadsOf, presenceOf, type CastingMaterial } from "../casting";
import { investmentsOf } from "../determinant";
import { genreOf, isProof, type StoryPlan } from "../plan";
import type { Span } from "../planner-long";
import type { Settings } from "../state";
import { asData } from "../untrusted";

/** The most characters one story_state answer holds. */
export const CONTEXT_MAX_CHARS = 7_000;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const data = (value: unknown, max = CONTEXT_MAX_CHARS) => asData(clip(JSON.stringify(value), max));

/** The parts before this one as planned: what happens in each chapter (two beats of it), and the choices after it with what they find, set and cost. */
export function priorPartsText(plan: StoryPlan, spans: Span[], index: number, titles: string[]): string {
  if (index === 0) return "No part has been planned before this one: this is the first part of the story.";
  const parts = spans.slice(0, index).map((span, i) => ({
    part: i + 1,
    title: titles[i],
    chapters: plan.acts
      .filter((a) => a.number >= span.from && a.number <= span.to)
      .map((a) => ({ number: a.number, place: a.place, time: a.time, present: a.present, beats: a.beats.slice(0, 2).map((b) => clip(b, 160)), hook: a.hook ? clip(a.hook, 120) : null })),
    choices: plan.actions
      .filter((a) => a.after >= span.from && a.after <= span.to)
      .map((a) => ({ key: a.key, after: a.after, kind: a.kind, label: a.label, finds: a.effects.reveals, sets: a.effects.flags, costs: Boolean(a.effects.cost), brings: a.present })),
  }));
  return `<prior_parts>\n${data(parts)}\n</prior_parts>`;
}

/**
 * The ledger of the story's threads at the start of this part: each thread's question and its reveals, with the part whose
 * choices find each (a reveal found by an earlier part's choices may be recalled by this one; one found by this part's choices
 * is for it to place; one found later is not to be found yet), and the costs paid on the way as the earlier parts planned them.
 */
export function threadsText(plan: StoryPlan, spans: Span[], index: number): string {
  const pack = genreOf(plan);
  const partOf = (reveal: string) => spans.findIndex((s) => s.findsClues.includes(reveal)) + 1;
  const threads = plan.threads.map((t) => ({
    key: t.key,
    kind: t.kind,
    question: t.question,
    proofNeeded: t.proofNeeded,
    opensIn: t.opensIn,
    resolvesIn: t.resolvesIn,
    reveals: t.reveals.map((r) => ({ key: r.key, text: r.text, pointsTo: r.pointsTo, toward: isProof(pack, t, r) ? "the truth" : "away from it", foundByPart: partOf(r.key) || null, status: !partOf(r.key) ? "not found by any part" : partOf(r.key) <= index ? "found by an earlier part's choices" : partOf(r.key) === index + 1 ? "this part's to place" : "found later" })),
  }));
  const earlier = plan.actions.filter((a) => a.after < spans[index].from);
  return `<threads>\n${data({ thisPart: index + 1, of: spans.length, threads, costsPaidBefore: earlier.filter((a) => a.effects.cost).length })}\n</threads>`;
}

/** Who is in the story, how the reader asked them to be present, and the chapters of the plan so far that they are on stage. */
export function castText(plan: StoryPlan, material: CastingMaterial, settings: Settings): string {
  const policy = castPolicyOf(settings);
  const leads = leadsOf(material);
  const people = plan.cast.map((c) => {
    const person = c.worldName ? material.candidates.find((x) => x.name === c.worldName) : undefined;
    return {
      key: c.key,
      name: c.name,
      role: c.role,
      fromTheWorld: Boolean(person),
      presence: person ? (presenceOf(person, policy, leads) ?? "as the story needs") : "invented for this story",
      onStageIn: plan.acts.filter((a) => a.present.includes(c.key)).map((a) => a.number),
    };
  });
  return `<cast>\n${data(people)}\n</cast>`;
}

/** The people the reader asked to have featured whom a choice of the part names or sides with: what the determinant-character check is about, for a reader of the part to weigh. */
export function investedText(plan: StoryPlan, material: CastingMaterial, settings: Settings, span: { from: number; to: number }): string {
  const policy = castPolicyOf(settings);
  const leads = leadsOf(material);
  const rows = plan.actions
    .filter((a) => a.after >= span.from && a.after <= span.to)
    .flatMap((a) =>
      investmentsOf(plan, [a.key]).flatMap((i) => {
        const member = plan.cast.find((c) => c.key === i.key);
        const person = member?.worldName ? material.candidates.find((c) => c.name === member.worldName) : undefined;
        return person && presenceOf(person, policy, leads) === "featured" ? [{ choice: a.key, after: a.after, person: i.name, how: i.how }] : [];
      }),
    );
  return rows.length ? `<invested_in>\n${data(rows)}\n</invested_in>` : "<invested_in>\nNo choice of this part names or sides with a person the reader asked to have featured.\n</invested_in>";
}

/** The most chronicled changes of a reader's world one continuity check reads: the latest, which a new part is likeliest to cut across. */
const READER_CHANGES_MAX = 40;

/**
 * What the reader's own stories have left in their world, for a check that a part keeps to it: the heroes of their finished
 * stories (people who joined the world) and what the stories established (each change with the story and chapter it comes from).
 * Only the reader layer is listed; the world the author wrote is the fixed facts and rules. Empty text for a run with no reader world.
 */
export async function readerWorldText(db: Db, readerWorldId: string | null | undefined, upTo?: number | null): Promise<string> {
  if (!readerWorldId) return "";
  const cutoff = upTo ?? undefined;
  const [snapshot, all] = await Promise.all([readerSnapshot(db, readerWorldId, cutoff), loadReaderOperations(db, readerWorldId)]);
  const ops = cutoff === undefined ? all : all.filter((o) => o.seq <= cutoff);
  const heroes = ops.flatMap((o) => (o.actor === "legacy" && o.body.kind === "entity.add" ? [{ name: o.body.name, about: o.body.description, story: o.storyId }] : []));
  const changes = ops.filter((o) => !(o.actor === "legacy" && o.body.kind === "entity.add")).slice(-READER_CHANGES_MAX);
  const lines = changes.map((o) => `${describeChange(snapshot.state, o.body)} (from a story of theirs, chapter ${o.chapter})`);
  return `<reader_world>\n${data({ heroes, established: lines }, 6_000)}\n</reader_world>`;
}
