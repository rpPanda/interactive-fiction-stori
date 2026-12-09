// How a doubt or a requested change reads as a question to the person who wrote the book. One table, in code, no model:
// each kind of proposal has its own wording, scale and "what the answer changes". Pure, so a page and a test share it.
import { AXIS_LABEL, STANDING_LABEL } from "@/src/world/describe";
import { AXES, STANDINGS, type Axis, type OperationBody, type Standing } from "@/src/world/operations";

/** A line of words with some in bold. */
export type Part = string | { b: string };

export type Verdict = "supports" | "partly" | "no";

export type QuestionKind =
  | "feeling"
  | "who"
  | "fact"
  | "claim"
  | "ending"
  | "event"
  | "knowledge"
  | "alias.add"
  | "alias.remove"
  | "rename"
  | "merge"
  | "split"
  | "describe"
  | "retire"
  | "restore"
  | "add"
  | "moment"
  | "other";

/** One feeling's own scale, lowest to highest, with the word we read marked. */
export interface Scale {
  axis: Axis;
  /** The axis, for naming its group of answers. */
  label: string;
  words: string[];
  ours: string;
}

export interface Wording {
  kind: QuestionKind;
  title: string;
  read: Part[];
  scale: Scale[] | null;
  /** The buttons of a question answered Yes or No. */
  yes: string;
  no: string;
  /** What each answer does to the world, said before it is given. */
  changes: string;
}

export interface DoubtInput {
  source: "doubt";
  op: OperationBody;
  /** A facts proposal's claim in words; empty for a relationship moment. */
  claim: string;
  verdict: Verdict | null;
  why: string;
  /** The people the check could not find named in the passage's part of the book. */
  absent: string[];
  name: (id: string) => string;
}

export interface AskedInput {
  source: "asked";
  op: OperationBody | null;
  summary: string;
  why: string;
  /** Who gains or loses mentions if it is accepted. */
  moved: { name: string; before: number; after: number }[];
  name: (id: string) => string;
  kindOf: (id: string) => string;
}

export type WordingInput = DoubtInput | AskedInput;

const KIND_WORD: Record<string, string> = { character: "person", place: "place", faction: "group", item: "thing" };

const strip = (text: string) => text.trim().replace(/[.\s]+$/, "");
const list = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}` : (items[0] ?? ""));
const bolds = (words: string[]): Part[] => words.flatMap((w, i): Part[] => (i === 0 ? [{ b: w }] : [i === words.length - 1 ? " and " : ", ", { b: w }]));

/** The standings of a moment as a short sentence: "Ann is fond of Ben". */
const momentLine = (op: Extract<OperationBody, { kind: "relationship.interact" }>, name: (id: string) => string) =>
  `${name(op.fromId)} ${op.standings.map((s) => STANDING_LABEL[s.word]).join(", ")} ${name(op.towardId)}`;

/** What a second reading said, in a sentence; nothing when it agreed. */
export function secondReading(verdict: Verdict | null, why: string): Part[] {
  const reason = strip(why);
  if (verdict === "partly") return ["A second reading wasn’t sure", ...(reason ? [`: “${reason}.”`] : ["."])];
  if (verdict === "no") return ["A second reading didn’t find it in the passage", ...(reason ? [`: “${reason}.”`] : ["."])];
  if (verdict === null) return ["A second reading didn’t get to this one."];
  return [];
}

/** Whether a check found a person the claim names missing from the part of the book it comes from. */
export const namesMissing = (names: string | null | undefined) => /not named in this part/.test(names ?? "");

/**
 * Only the strength of a word was doubted: a moment between two named people that a second reading found partly
 * supported. Whoever the passage names or leaves out is not in question, so it is the one doubt that can be kept in bulk.
 */
export function isStrengthOnly(op: OperationBody, checks: { names: string | null; judge: { verdict: Verdict } | null }): boolean {
  return op.kind === "relationship.interact" && checks.judge?.verdict === "partly" && !namesMissing(checks.names);
}

function feelingTitle(from: string, toward: string, standings: Standing[]): string {
  if (standings.length > 1) return `How does ${from} regard ${toward} here?`;
  switch (standings[0].axis) {
    case "trust":
      return `How far does ${from} trust ${toward} here?`;
    case "respect":
      return `How much does ${from} respect ${toward} here?`;
    case "fear":
      return `How afraid is ${from} of ${toward} here?`;
    default:
      return `How does ${from} feel about ${toward} here?`;
  }
}

function doubtWording(input: DoubtInput): Wording {
  const { op, name } = input;
  const second = secondReading(input.verdict, input.why);
  const yes = { yes: "Yes, keep it", no: "No, leave it out" };
  const settles = "No leaves it out, so no story leans on it.";
  if (input.absent.length) {
    const who = list(input.absent);
    const one = input.absent.length === 1;
    const claim = op.kind === "relationship.interact" ? momentLine(op, name) : strip(input.claim);
    return {
      kind: "who",
      title: `${one ? "Is" : "Are"} ${who} in this passage?`,
      read: ["We read this as ", { b: claim }, `, but ${who} ${one ? "isn’t" : "aren’t"} named in this part of the book, so we couldn’t check who it means. `, ...second],
      scale: null,
      yes: one ? `Yes, it’s ${who}` : "Yes, they are",
      no: "No, someone else",
      changes: `Yes keeps this one reading only. It doesn’t make any other words in the book count as ${who}. ${settles}`,
    };
  }
  if (op.kind === "relationship.interact") {
    const scale = AXES.flatMap((axis): Scale[] => {
      const standing = op.standings.find((s) => s.axis === axis);
      return standing ? [{ axis, label: AXIS_LABEL[axis], words: [...STANDINGS[axis]], ours: standing.word }] : [];
    });
    return {
      kind: "feeling",
      title: feelingTitle(name(op.fromId), name(op.towardId), op.standings),
      read: ["We read ", ...bolds(op.standings.map((s) => s.word)), ". ", ...second],
      scale,
      ...yes,
      changes: `Your word is recorded for this moment only; a later moment can move it again. “The passage doesn’t show it” leaves the moment out.`,
    };
  }
  const claim = strip(input.claim);
  const quoted: Part[] = ["We read: ", { b: claim }, ". ", ...second];
  switch (op.kind) {
    case "fact.state": {
      const speaker = op.says ? name(op.says) : null;
      const said = speaker ? `${speaker} says that ` : "";
      const body = speaker && claim.startsWith(said) ? claim.slice(said.length) : claim;
      return {
        kind: speaker ? "claim" : "fact",
        title: `Is it true that ${body}?`,
        read: speaker ? [{ b: speaker }, " says this in the passage. ", ...second] : quoted,
        scale: null,
        ...yes,
        changes: speaker ? `Yes counts it as true only where the book backs ${speaker} up. ${settles}` : `Yes puts it in your world from this part on. ${settles}`,
      };
    }
    case "fact.revise": {
      const ended = /it stops being true that (.*)$/.exec(claim)?.[1];
      return {
        kind: "ending",
        title: ended ? `Has it stopped being true that ${ended}?` : `Does this end something? ${claim}`,
        read: quoted,
        scale: null,
        ...yes,
        changes: `Yes ends it at this part. ${settles}`,
      };
    }
    case "event.add":
      return { kind: "event", title: `Did this happen: ${claim}?`, read: ["A second reading looked at the passage. ", ...second], scale: null, ...yes, changes: `Yes adds it to the story’s events. ${settles}` };
    case "knowledge.record": {
      const who = name(op.whoId);
      const other = op.otherId ? name(op.otherId) : null;
      const title =
        op.act === "learns"
          ? `Does ${who} learn this${other ? ` from ${other}` : ""}?`
          : op.act === "reveals"
            ? other
              ? `Does ${who} tell ${other} this?`
              : `Does ${who} let this out?`
            : `Does ${who} hold this back${other ? ` from ${other}` : ""}?`;
      return { kind: "knowledge", title, read: ["We read: ", { b: strip(op.what) }, ". ", ...second], scale: null, ...yes, changes: `Yes records it as what ${who} knows from here. ${settles}` };
    }
    default:
      return { kind: "other", title: `Is this right: ${claim}?`, read: quoted, scale: null, ...yes, changes: settles };
  }
}

function askedWording(input: AskedInput): Wording {
  const { op, name } = input;
  const why: Part[] = input.why ? ["Why: ", input.why] : [];
  const yes = { yes: "Yes, make the change", no: "No, leave it" };
  const moved = input.moved
    .filter((m) => m.before !== m.after)
    .map((m) => `${m.name} goes from ${m.before} to ${m.after} mentions`);
  const counts = moved.length ? ` ${list(moved)}.` : "";
  const unchanged = " No mention counts change.";
  const of = (id: string) => KIND_WORD[input.kindOf(id)] ?? "thing";
  const base = { scale: null, read: why, ...yes };
  switch (op?.kind) {
    case "entity.alias.add":
      return {
        ...base,
        kind: "alias.add",
        title: `Is “${op.alias}” ${name(op.entityId)}?`,
        changes: `Yes adds “${op.alias}” as another name for ${name(op.entityId)}, wherever the book prints it.${moved.length ? counts : unchanged}`,
      };
    case "entity.alias.remove":
      return {
        ...base,
        kind: "alias.remove",
        title: `Should “${op.alias}” stop counting as ${name(op.entityId)}?`,
        changes: `Yes takes “${op.alias}” off ${name(op.entityId)}, wherever the book prints it.${moved.length ? counts : unchanged}`,
      };
    case "entity.rename":
      return { ...base, kind: "rename", title: `Should ${name(op.entityId)} be called ${op.name}?`, changes: `Yes changes the name everywhere your world shows it.${counts || unchanged}` };
    case "entity.merge":
      return {
        ...base,
        kind: "merge",
        title: `Are ${name(op.fromId)} and ${name(op.intoId)} the same ${of(op.fromId)}?`,
        changes: `Yes joins them into one, with every mention and moment of both.${counts} You can undo it afterwards.`,
      };
    case "entity.split":
      return { ...base, kind: "split", title: `Is “${op.name}” a different ${of(op.fromId)} from ${name(op.fromId)}?`, changes: `Yes gives “${op.name}” an entry of its own and moves its names off ${name(op.fromId)}.${counts}` };
    case "entity.describe":
      return { ...base, kind: "describe", title: `Describe ${name(op.entityId)} this way?`, changes: "Yes replaces the description. No mention counts change." };
    case "entity.retire":
      return { ...base, kind: "retire", title: `Leave ${name(op.entityId)} out of your world?`, changes: `Yes takes them out of the world’s people, places and groups, with their moments. You can bring them back.${counts}` };
    case "entity.restore":
      return { ...base, kind: "restore", title: `Bring ${name(op.entityId)} back?`, changes: `Yes puts them back in your world.${counts}` };
    case "entity.add":
      return { ...base, kind: "add", title: `Add ${op.name} as a ${KIND_WORD[op.entityKind] ?? "thing"}?`, changes: `Yes adds a new entry.${op.aliases.length ? ` It also goes by ${list(op.aliases.map((a) => `“${a}”`))}.` : ""}${counts}` };
    case "relationship.interact":
      return { ...base, kind: "moment", title: `Record that ${momentLine(op, name)} here?`, changes: "Yes adds this moment to your world, where the passage shows it." };
    default:
      return { ...base, kind: "other", title: "Make this change?", read: [{ b: input.summary }, ...(why.length ? [". ", ...why] : [])], changes: `Nothing changes until you say yes.${counts}` };
  }
}

/** One proposal as a question: its title, what we read, the scale if it has one, and what each answer does. */
export function wordQuestion(input: WordingInput): Wording {
  return input.source === "doubt" ? doubtWording(input) : askedWording(input);
}

/** Splits a quote at its ellipses into the pieces the book prints, for marking them in their paragraph. */
const pieces = (quote: string) => quote.split(/\s*(?:\.{3}|\u2026)\s*/).map((p) => p.trim()).filter((p) => p.length >= 4);

export interface Excerpt {
  text: string;
  mark: boolean;
}

const REACH = { before: 240, after: 160 };

/**
 * The paragraph around a quote with the quote marked, cut near its words. The quote is kept apart from the paragraph by
 * typography as often as not, so a quote that is not found word for word is shown on its own, marked.
 */
export function excerptOf(paragraph: string | undefined, quote: string): Excerpt[] {
  const found = paragraph
    ? pieces(quote).map((p) => {
        const at = paragraph.indexOf(p);
        return at < 0 ? null : ([at, at + p.length] as const);
      })
    : [];
  if (!paragraph || !found.length || found.some((f) => !f)) return quote.trim() ? [{ text: quote.trim(), mark: true }] : [];
  const spans = found as (readonly [number, number])[];
  const word = (i: number, dir: 1 | -1) => {
    // Cut at a space, so a word is never split.
    let at = i;
    while (at > 0 && at < paragraph.length && paragraph[at] !== " ") at += dir;
    return at;
  };
  const from = spans[0][0] - REACH.before > 0 ? word(spans[0][0] - REACH.before, 1) : 0;
  const to = spans[spans.length - 1][1] + REACH.after < paragraph.length ? word(spans[spans.length - 1][1] + REACH.after, -1) : paragraph.length;
  const out: Excerpt[] = [];
  let cursor = from;
  for (const [a, b] of spans) {
    if (a > cursor) out.push({ text: paragraph.slice(cursor, a), mark: false });
    out.push({ text: paragraph.slice(Math.max(a, cursor), b), mark: true });
    cursor = Math.max(b, cursor);
  }
  if (cursor < to) out.push({ text: paragraph.slice(cursor, to), mark: false });
  if (from > 0) out[0] = { ...out[0], text: `\u2026 ${out[0].text.trimStart()}` };
  if (to < paragraph.length) out[out.length - 1] = { ...out[out.length - 1], text: `${out[out.length - 1].text.trimEnd()} \u2026` };
  return out;
}

export interface Person {
  id: string;
  name: string;
  mentions: number;
}

/** One doubt or requested change as the page shows it. Plain data, so it can cross to the browser. */
export interface Question {
  id: string;
  /** Asked for by the author in their own words, rather than doubted by a check. */
  asked: boolean;
  /** The author's own words, for a question they asked. */
  instruction: string | null;
  kind: QuestionKind;
  title: string;
  /** The part of the book, in words: "Chapter 6". */
  where: string;
  /** What sort of doubt, or who toward whom, in a few words. */
  about: string;
  /** The part's index in the book, for putting questions in book order; null when it has none. */
  column: number | null;
  quote: Excerpt[];
  passage: { href: string; label: string } | null;
  read: Part[];
  scale: Scale[] | null;
  yes: string;
  no: string;
  changes: string;
  /** For an asked change that rewrites text. */
  diff: { was: string | null; now: string | null } | null;
  strengthOnly: boolean;
  /** Who it is about, the most named first. */
  people: Person[];
  /** Whether stories meet it: it names only the people stories meet most, or the author asked it. */
  shape: boolean;
}

/** The people a question is about decide whether it shapes stories: all of them are among the most named, or the author asked. */
export function shapesStories(people: Pick<Person, "id">[], asked: boolean, main: ReadonlySet<string>): boolean {
  return asked || (people.length > 0 && people.every((p) => main.has(p.id)));
}

/**
 * Whether the page says nothing is waiting instead of showing the queue. Not while a group or the "can wait" list is in
 * view: answering its last question leaves its answers, with their Undo, where they are.
 */
export const queueIsEmpty = (total: number, view: { group?: string; show?: string }) => total === 0 && !view.group && !view.show;

export interface Group<Q> {
  key: string;
  label: string;
  /** The people the group is about, one or two. */
  people: Person[];
  questions: Q[];
  /** How much its people are named, for putting the groups most stories meet first. */
  weight: number;
}

/**
 * Questions that shape stories, grouped by the pair or person they are about, those with most to answer first (the most-named people breaking a tie); and the rest, which can
 * wait. Within a group the order given is kept.
 */
export function groupQuestions<Q extends Pick<Question, "people" | "shape">>(questions: Q[]): { shape: Group<Q>[]; wait: Q[] } {
  const groups = new Map<string, Group<Q>>();
  for (const q of questions.filter((x) => x.shape)) {
    const people = q.people.slice(0, 2);
    const key = people.length ? people.map((p) => p.id).sort().join(".") : "book";
    const group = groups.get(key) ?? { key, label: people.length ? list(people.map((p) => p.name)) : "The book as a whole", people, questions: [], weight: people.length ? Math.min(...people.map((p) => p.mentions)) : Infinity };
    group.questions.push(q);
    groups.set(key, group);
  }
  return {
    shape: [...groups.values()].sort((a, b) => b.questions.length - a.questions.length || b.weight - a.weight || a.key.localeCompare(b.key)),
    wait: questions.filter((x) => !x.shape),
  };
}
