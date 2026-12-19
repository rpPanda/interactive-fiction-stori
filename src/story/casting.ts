// Casting from a world: who in it could play each role in a story, scored in code from the character sheets, tensions and bonds.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { NEWCOMER, worldLens } from "@/src/agents/tools/world";
import type { Condition, GenrePack } from "@/src/packs/schema";
import { SIGNALS } from "@/src/packs/schema";
import { judgedStandings } from "@/src/world/material";
import { AXES, type Axis, type PairStanding, type TensionSnapshot } from "@/src/world/operations";
import { loadInteractions, standingsOver, type InteractionRow } from "@/src/viewer/relationships";
import { readerSnapshot } from "@/src/world/reader-world";
import { interactionsAt, pinFor, snapshotAt, topEntities } from "@/src/world/snapshot";
import { DEFAULT_CAST, optedInLeads, PRESENCES, type CastPicker, type CastSettings, type Presence } from "./cast-policy";
import { namedLimits, neverAppear, type NamedLimit } from "./limits";
import type { StoryPlan } from "./plan";
import { asData } from "./untrusted";
import { CHARACTERS } from "./world";

export type Age = "adult" | "minor" | "unknown";

export interface CastingCandidate {
  /** The world entity's ID, which a reader's cast settings name. Absent in material built by hand. */
  id?: string;
  name: string;
  description: string;
  mentions: number;
  age: Age;
  dead: boolean;
  summary: string;
  traits: string;
  wants: string;
  fears: string;
  speech: string;
  /** Whether the sheet holds a secret. The secret itself is never read. */
  hasSecret: boolean;
  tensions: { nature: string; stake: string; with: string[] }[];
}

/** How one character stands toward another in the book: the latest word on each axis, and the latest moment behind them. */
export interface WorldBond {
  from: string;
  toward: string;
  standings: { axis: Axis; word: string }[];
  moment: string;
  /** Set where the standings are the author-approved judgement of the whole run of moments (Engine I5), not the latest word on each axis. */
  judged?: true;
}

export interface CastingMaterial {
  candidates: CastingCandidate[];
  bonds: WorldBond[];
  /** Every active character's name in the world, not only the candidates: an invented person may take none of them. */
  allNames?: string[];
  /** For material cut at an entry seat: the names of the people the book has not yet met there, who must not be named in a story that begins there. Also those the author keeps out of every story (limits). */
  later?: string[];
  /** What the world's author ruled of some characters (Engine H4): the people who never appear are not in `candidates` and are in `later`; those who are never the culprit are checked by castProblems. */
  limits?: NamedLimit[];
}

/** Keep explicit minor claims and non-adult world records; an adult world record can supply a plan's missing age. */
export function ageWithRecord(planned: Age, recorded: Age): Age {
  if (planned === "minor" || recorded === "minor") return "minor";
  if (recorded === "unknown") return "unknown";
  return recorded;
}

/** The reader's age is authoritative; a plan may expose a contradiction, but may not supply an age the reader did not give. */
export function leadAgeOf(readerAbout: string | null | undefined, plannedAbout?: string | null): Age {
  const readerAge = ageOf(readerAbout);
  return readerAge === "adult" && ageOf(plannedAbout) === "minor" ? "minor" : readerAge;
}

/** A shared fail-closed message for a role or relationship that requires an adult. */
export function adultOnlyProblem(subject: string, age: Age, relationship: string): string | null {
  if (age === "adult") return null;
  return `${subject} is ${age === "minor" ? "a minor" : "of unknown age"}, so cannot ${relationship}: only an adult may`;
}

/** Keep world-record age evidence on the accepted plan for later chapter checks. */
export function withWorldAges(plan: StoryPlan, material: CastingMaterial): StoryPlan {
  return {
    ...plan,
    cast: plan.cast.map((member) => {
      const record = member.worldName ? material.candidates.find((candidate) => candidate.name === member.worldName) : undefined;
      return record ? { ...member, age: ageWithRecord(member.age, record.age) } : member;
    }),
  };
}

const MOMENT_MAX = 300;

/** The numbers an age can be said in: "twenty-one", "one-and-twenty", "sixteen", "45". */
const UNITS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 } as const;
const TEENS = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 } as const;
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 } as const;
const alt = (words: Record<string, number>) => Object.keys(words).join("|");
const NUMBER = new RegExp(
  `\\b(?:(${alt(UNITS)})[-\\s]and[-\\s](${alt(TENS)})|(${alt(TENS)})(?:-(${alt(UNITS)}))?|(${alt(TEENS)})|(\\d{1,3})|(?:aged?|of|is|was|at)\\s+(${alt(UNITS)})|(${alt(UNITS)})\\s+years?)\\b`,
  "g",
);

/** The first age stated in the text. "Not yet eighteen" is seventeen and "over twenty-one" is twenty-two. */
function statedAge(text: string): number | null {
  for (const m of text.matchAll(NUMBER)) {
    const [, unitFirst, tensLast, tens, unitLast, teen, digits, unitAfter, unitBefore] = m;
    const n = unitFirst
      ? UNITS[unitFirst as keyof typeof UNITS] + TENS[tensLast as keyof typeof TENS]
      : tens
        ? TENS[tens as keyof typeof TENS] + (unitLast ? UNITS[unitLast as keyof typeof UNITS] : 0)
        : teen
          ? TEENS[teen as keyof typeof TEENS]
          : digits
            ? Number(digits)
            : UNITS[(unitAfter ?? unitBefore) as keyof typeof UNITS];
    const before = text.slice(Math.max(0, m.index - 14), m.index);
    if (/(not yet|under|almost|nearly|not quite|less than|younger than)\s+(about\s+)?$/.test(before)) return n - 1;
    if (/(over|above|more than|older than)\s+$/.test(before)) return n + 1;
    return n;
  }
  return null;
}

const NO_AGE = /^\s*(unknown|not (stated|given|known)|no age|the book (gives|states) no)/i;
const ADULT_WORDS = /\b(adult|widow|widower|married|middle-aged|elderly|grown)\b/i;
const MINOR_WORDS = /\b(child|infant|baby|toddler|schoolboy|schoolgirl|at school)\b/i;

/**
 * Whether a sheet's age line makes someone an adult or a minor. A stated number decides, unless the line opens by saying
 * the age is unknown: then any number in it belongs to someone else, and only plain words about the person count.
 */
export function ageOf(ageText: string | null | undefined): Age {
  const text = (ageText ?? "").replace(/[‐-―]/g, "-").trim().toLowerCase();
  if (!text) return "unknown";
  if (!NO_AGE.test(text)) {
    const n = statedAge(text);
    if (n !== null && n > 0 && n < 120) return n < 18 ? "minor" : "adult";
  }
  if (ADULT_WORDS.test(text)) return "adult";
  if (MINOR_WORDS.test(text)) return "minor";
  return "unknown";
}

const HEDGE = /\b(nearly|almost|believed|thought|supposed|reported|rumou?red|whether|feigned|faked|falsely|apparently)\b/i;
const DEAD_WORDS = /\b(dead|died|killed|deceased|murdered|the late)\b|['’]s (late|deceased)\b/i;
/** "The late Mr. Hale's steward" is a living man; the dead one is Mr. Hale. */
const LATE_OWNER = /\bthe late [^;,]*?['’]s\b/gi;

/** Whether a line of a sheet or description says its subject is dead: died, killed, deceased, the late. Clauses that hedge ("believed dead", "nearly killed") do not count. */
export function deadOf(text: string | null | undefined): boolean {
  return (text ?? "")
    .replace(LATE_OWNER, "")
    .split(/[.;,—]|\bbut\b|\bwhile\b/i)
    .some((clause) => !HEDGE.test(clause) && DEAD_WORDS.test(clause));
}

const stated = (text: string) => text.trim() !== "" && !/^(unknown|none|not (stated|given|shown)|no\b)/i.test(text.trim());

/** What casting reads of a world, as the live projection or a snapshot gives it. */
interface CastingSource {
  rows: { id: string; name: string; description: string; mention_count: number; summary: string | null; age: string | null; status: string | null; traits: string | null; wants: string | null; fears: string | null; speech: string | null; has_secret: boolean }[];
  tensions: TensionSnapshot[];
  /** The name of each entity in the world, whatever its status. */
  nameOf: (id: string) => string | undefined;
  interactions: InteractionRow[];
  /** Every active character's name. */
  everyone: string[];
  /** In a cut view, the names of the people the book has not yet met there. */
  later?: string[];
  /** The standings the author approved for major pairs, by "from>toward" of the characters they stand for; not in a cut view, which would show the whole run of the book. */
  judged?: Map<string, PairStanding>;
}

async function liveSource(db: Db, worldId: string): Promise<CastingSource> {
  const field = (name: string) => sql<string | null>`d.sheets -> e.id::text -> ${sql.lit(name)} ->> 'text'`.as(name);
  const rows = await db
    .selectFrom("entity as e")
    .leftJoin("world_derived as d", "d.world_id", "e.world_id")
    .select([
      "e.id",
      "e.name",
      "e.description",
      "e.mention_count",
      field("summary"),
      field("age"),
      field("status"),
      field("traits"),
      field("wants"),
      field("fears"),
      field("speech"),
      sql<boolean>`coalesce(jsonb_exists(d.sheets -> e.id::text, 'secrets'), false)`.as("has_secret"),
    ])
    .where("e.world_id", "=", worldId)
    .where("e.status", "=", "active")
    .where("e.kind", "=", "character")
    .orderBy("e.mention_count", "desc")
    .orderBy("e.name")
    .limit(CHARACTERS)
    .execute();

  const derived = await db.selectFrom("world_derived").select("tensions").where("world_id", "=", worldId).executeTakeFirst();
  const tensions = Object.values((derived?.tensions ?? {}) as unknown as Record<string, TensionSnapshot>);
  const partyIds = [...new Set(tensions.flatMap((t) => t.parties))];
  const names = new Map(
    partyIds.length ? (await db.selectFrom("entity").select(["id", "name"]).where("world_id", "=", worldId).where("id", "in", partyIds).execute()).map((e) => [e.id, e.name]) : [],
  );
  const { interactions } = await loadInteractions(db, worldId);
  const everyone = await db.selectFrom("entity").select("name").where("world_id", "=", worldId).where("status", "=", "active").where("kind", "=", "character").execute();
  return {
    rows: rows.map((r) => ({ id: r.id, name: r.name, description: r.description, mention_count: r.mention_count, has_secret: r.has_secret, summary: r.summary, age: r.age, status: r.status, traits: r.traits, wants: r.wants, fears: r.fears, speech: r.speech })),
    tensions,
    nameOf: (id) => names.get(id),
    interactions,
    everyone: everyone.map((e) => e.name),
  };
}

async function snapshotSource(db: Db, worldId: string, seq: number, asOf?: string, readerWorldId?: string, readerWorldOps?: number): Promise<CastingSource> {
  // A reader's own world: the book at their edition with what their stories added, among it the people they invented and the heroes who stayed.
  const own = readerWorldId ? await readerSnapshot(db, readerWorldId, readerWorldOps) : null;
  const snapshot = own ?? (await snapshotAt(db, worldId, seq));
  const { state, mentions } = snapshot;
  // A cut view: only those the book has met by then, a sheet line only where its passages reach that far, a tension or a
  // moment only once its part has begun, and the whole-book description withheld (it may tell what comes later).
  const lens = asOf ? await worldLens(db, { worldId, seq, asOf, ...(readerWorldId ? { readerWorldId, ...(readerWorldOps === undefined ? {} : { readerWorldOps }) } : {}) }) : null;
  // As the tools show a sheet: in a cut view a line needs passages, and every one of them at or before the cutoff.
  const shows = (line: { passages: string[] }) => !lens || lens.wholly(line.passages);
  const text = (id: string, field: string) => {
    const line = state.sheets[id]?.[field];
    return line && shows(line) ? line.text : null;
  };
  // Under the name the book has used by then (its own, else the alias used first); someone the book has named in no form yet is not
  // a candidate, and the name they will be known by is one the story may not use. The ID stays their identity.
  const callable = (e: { id: string }) => !lens || (lens.met(e.id) && lens.names(state.entities[e.id]).length > 0);
  const invented = own?.invented ?? [];
  const rows = [
    ...topEntities(snapshot, "character", CHARACTERS).filter((e) => !invented.includes(e.id)),
    ...invented.flatMap((id) => (state.entities[id]?.status === "active" && state.entities[id].kind === "character" ? [state.entities[id]] : [])),
  ]
    .filter(callable)
    .map((e) => ({
      id: e.id,
      name: lens ? lens.shown(e) : e.name,
      description: lens ? "" : e.description,
      mention_count: mentions[e.id] ?? 0,
      summary: text(e.id, "summary"),
      age: text(e.id, "age"),
      status: text(e.id, "status"),
      traits: text(e.id, "traits"),
      wants: text(e.id, "wants"),
      fears: text(e.id, "fears"),
      speech: text(e.id, "speech"),
      has_secret: Boolean(state.sheets[e.id]?.secrets) && shows(state.sheets[e.id].secrets),
    }));
  const interactions = await interactionsAt(db, snapshot);
  return {
    rows,
    // A tension stands from its part: its nature and parties are there once the part has begun. Its stake and trigger are the
    // model's words about the book, and show only where the tension cites passages and every one is at or before the cutoff.
    tensions: Object.values(state.tensions)
      .filter((t) => !lens || lens.started(t.from))
      .map((t) => (lens ? { ...t, stake: lens.words(t.passages, t.stake), trigger: lens.words(t.passages, t.trigger) } : t)),
    nameOf: (id) => {
      const e = state.entities[id];
      return e && lens ? lens.shown(e) : e?.name;
    },
    // A moment's summary and the standings it leaves are the world's words about it: with a citation after the cutoff, or none, neither reaches a bond.
    interactions: interactions.filter((i) => !lens || (lens.see(i) !== null && lens.wholly(i.passages))),
    everyone: Object.values(state.entities).filter((e) => e.status === "active" && e.kind === "character").map((e) => e.name),
    ...(lens ? {} : { judged: judgedStandings(state) }),
    // The names the story may not use: those of people the book has not yet met, and the names the book has yet to use of people it has met under another.
    ...(lens ? { later: Object.values(state.entities).filter((e) => e.status === "active" && e.kind === "character" && (!lens.met(e.id) || lens.nameHidden(e))).map((e) => e.name) } : {}),
  };
}

/**
 * The world's most-named active characters with their sheets (never the secrets), tensions, and the bonds among them,
 * as the world stood at `seq` (what a story pinned), or from the live projection when no seq is given.
 */
export async function loadCastingMaterial(db: Db, worldId: string, seq?: number | string | null, opts: { asOf?: string; readerWorldId?: string | null; readerWorldOps?: number | null } = {}): Promise<CastingMaterial> {
  if (opts.asOf && seq == null) throw new Error("a cast cut at a part of the book needs the pinned version of the world");
  if (opts.readerWorldId && seq == null) throw new Error("a reader's world is read on a pinned version of the world");
  const { rows, tensions, nameOf, interactions, everyone, later, judged } = seq == null ? await liveSource(db, worldId) : await snapshotSource(db, worldId, Number(seq), opts.asOf, opts.readerWorldId ?? undefined, opts.readerWorldOps ?? undefined);

  const candidates = rows.map((r): CastingCandidate => {
    const text = (value: string | null) => (value ?? "").trim();
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      mentions: r.mention_count,
      age: ageOf(r.age),
      dead: /^the late\b/i.test(r.name) || deadOf(r.status) || deadOf(r.description) || deadOf(r.age),
      summary: text(r.summary),
      traits: text(r.traits),
      wants: text(r.wants),
      fears: text(r.fears),
      speech: text(r.speech),
      hasSecret: r.has_secret,
      tensions: tensions
        .filter((t) => t.parties.includes(r.id))
        .map((t) => ({ nature: t.nature, stake: t.stake, with: t.parties.filter((p) => p !== r.id).map((p) => nameOf(p) ?? "").filter(Boolean) })),
    };
  });

  const ids = new Map(rows.map((r) => [r.id, r.name]));
  const byPair = new Map<string, typeof interactions>();
  for (const i of interactions) {
    if (!ids.has(i.fromId) || !ids.has(i.towardId) || i.fromId === i.towardId) continue;
    const key = `${i.fromId}>${i.towardId}`;
    byPair.set(key, [...(byPair.get(key) ?? []), i]);
  }
  const bonds = [...byPair.values()].map((pair): WorldBond => {
    const { fromId, towardId } = pair[0];
    const { now } = standingsOver(pair, fromId, towardId);
    // Where the author approved a judgement of the whole run of moments, it is the pair's standing: the latest word can be a passing reaction.
    const verdict = judged?.get(`${fromId}>${towardId}`);
    return {
      from: ids.get(fromId)!,
      toward: ids.get(towardId)!,
      standings: verdict ? verdict.standings.map((s) => ({ axis: s.axis, word: s.word })) : AXES.flatMap((axis) => (now[axis] ? [{ axis, word: now[axis] }] : [])),
      // A judgement is shown with its own arc: the latest moment can be the passing reaction it does not stand on.
      moment: (verdict ? verdict.arc : pair[pair.length - 1].summary).slice(0, MOMENT_MAX),
      ...(verdict ? { judged: true as const } : {}),
    };
  });
  // The author's limits (Engine H4): who never appears is not a candidate and is a name the story may not use.
  const limits = await namedLimits(db, worldId, seq);
  const out = neverAppear(limits);
  const kept = [...(later ?? []), ...out.filter((n) => !(later ?? []).includes(n))];
  return {
    candidates: candidates.filter((c) => !out.includes(c.name)),
    bonds: bonds.filter((b) => !out.includes(b.from) && !out.includes(b.toward)),
    allNames: everyone,
    ...(kept.length ? { later: kept } : {}),
    ...(limits.length ? { limits } : {}),
  };
}

/** The bonds where both ends are among the names, in both directions. */
export function bondsAmong(material: Pick<CastingMaterial, "bonds">, names: string[]): WorldBond[] {
  const set = new Set(names);
  return material.bonds.filter((b) => set.has(b.from) && set.has(b.toward));
}

type Signal = (typeof SIGNALS)[number];

export interface RoleSpec {
  role: string;
  /** A romantic role is never cast with a minor or a character of unknown age. */
  romantic: boolean;
  /** The world's leading characters (its most-mentioned) are not cast against the book: never the culprit, the false suspect or the pressure. */
  spareLeads?: boolean;
  /** Points each unit of a signal adds to a character's score for the role: the role's optional conditions, graded. */
  weights: Partial<Record<Signal, number>>;
  /** What must hold of a character's signals to play the role at all, and what must not. */
  conditions?: { required: Condition[]; forbidden: Condition[] };
  /** The story cannot do without the role: a character set to the background never takes it. */
  core?: boolean;
  /** The most people who may hold the role in one story. */
  max?: number;
  /** False for a role only someone invented for the story may take. */
  canon?: boolean;
  /** Someone the reader's entry seat meets may take the role. */
  seat?: boolean;
}

/** The roles of a genre as casting scores them, from its pack: the weights, conditions and flags are the whole of the scoring, and change in the pack. */
export const rolesOf = (pack: Pick<GenrePack, "roles">): RoleSpec[] =>
  pack.roles.map((r) => ({
    role: r.key,
    romantic: r.adultOnly,
    ...(r.sparesLeads ? { spareLeads: true } : {}),
    weights: r.score?.weights ?? {},
    ...(r.conditions.required.length || r.conditions.forbidden.length ? { conditions: r.conditions } : {}),
    ...(r.required ? { core: true } : {}),
    ...(r.max !== undefined ? { max: r.max } : {}),
    ...(r.canBeCanon && !r.mustBeInvented ? {} : { canon: false }),
    ...(r.seat ? { seat: true } : {}),
  }));

/** How many of the most-mentioned characters count as the world's leads. */
const LEADS = 3;
const SIGNAL_CAP = 3;
const BONDS_CAP = 6;
const MIN_SCORE = 1;
const DARK = new Set(["grievance", "debt", "secret", "rivalry"]);

/** The names of the world's leading characters: its three most named, in a world with enough people for there to be leads. */
export function leadsOf(material: Pick<CastingMaterial, "candidates">): Set<string> {
  const people = material.candidates;
  return new Set((people.length > LEADS * 3 ? [...people] : []).sort((a, b) => b.mentions - a.mentions).slice(0, LEADS).map((c) => c.name));
}

/**
 * How present the reader wants a person: what they set for them, else what the default says of the leads (central: featured;
 * absent: absent), else nothing was asked.
 */
export function presenceOf(candidate: Pick<CastingCandidate, "id" | "name">, cast: CastSettings, leads: Set<string>): Presence | null {
  const set = candidate.id ? cast.presence[candidate.id] : undefined;
  if (set && PRESENCES.includes(set)) return set;
  if (!leads.has(candidate.name)) return null;
  return cast.default === "leads-central" ? "featured" : cast.default === "leads-absent" ? "absent" : null;
}

const IN_WORDS: Record<string, { axis: Axis; words: readonly string[] }> = {
  distrustedBy: { axis: "trust", words: ["distrusts", "doubts"] },
  dislikedBy: { axis: "affection", words: ["hates", "dislikes"] },
  disdainedBy: { axis: "respect", words: ["despises", "disdains"] },
  trustedBy: { axis: "trust", words: ["trusts", "confides"] },
  respectedBy: { axis: "respect", words: ["respects", "admires"] },
  fondOf: { axis: "affection", words: ["fond", "loves"] },
  fearedBy: { axis: "fear", words: ["afraid", "terrified"] },
};

const PHRASE: Record<string, string> = {
  distrusts: "distrusts",
  doubts: "doubts",
  trusts: "trusts",
  confides: "confides in",
  hates: "hates",
  dislikes: "dislikes",
  fond: "is fond of",
  loves: "loves",
  despises: "despises",
  disdains: "disdains",
  respects: "respects",
  admires: "admires",
  afraid: "is afraid of",
  terrified: "is terrified of",
};

const clip = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
};

const wordOn = (bond: WorldBond, axis: Axis) => bond.standings.find((s) => s.axis === axis)?.word;
const article = (nature: string) => (/^[aeiou]/.test(nature) ? "an" : "a");
const STAKE_MAX = 110;

interface Scored {
  value: number;
  reason: string | null;
}

/** Each signal of a candidate: how much of it there is (counts capped), and the sentence that says why. */
function signalsOf(c: CastingCandidate, bonds: WorldBond[], mostMentions: number): Record<Signal, Scored> {
  const toward = bonds.filter((b) => b.toward === c.name);
  const from = bonds.filter((b) => b.from === c.name);
  const tensionReason = (t: CastingCandidate["tensions"][number]) =>
    `party to ${article(t.nature)} ${t.nature}${t.with.length ? ` with ${t.with.join(" and ")}` : ""}${t.stake ? `: ${clip(t.stake, STAKE_MAX)}` : ""}`;
  const tensionSignal = (match: (nature: string) => boolean): Scored => {
    const own = c.tensions.filter((t) => match(t.nature));
    return { value: Math.min(own.length, SIGNAL_CAP), reason: own.length ? tensionReason(own[0]) : null };
  };
  const inbound = (key: string): Scored => {
    const { axis, words } = IN_WORDS[key];
    const holders = toward.flatMap((b) => {
      const word = wordOn(b, axis);
      return word && words.includes(word) ? [{ name: b.from, word }] : [];
    });
    const shown = holders.slice(0, 2).map((h) => `${h.name} ${PHRASE[h.word]} them`);
    if (holders.length > 2) shown.push(`${holders.length - 2} more too`);
    return { value: Math.min(holders.length, SIGNAL_CAP), reason: holders.length ? shown.join(", ") : null };
  };
  const hostile = from.flatMap((b) => {
    const trust = wordOn(b, "trust");
    const respect = wordOn(b, "respect");
    const word = trust === "distrusts" || trust === "doubts" ? trust : respect === "despises" || respect === "disdains" ? respect : null;
    return word ? [`${PHRASE[word]} ${b.toward}`] : [];
  });
  const prominence = mostMentions > 0 ? c.mentions / mostMentions : 0;
  const counterparts = new Set([...toward.map((b) => b.from), ...from.map((b) => b.toward)]);
  return {
    darkTensions: tensionSignal((n) => DARK.has(n)),
    tensions: tensionSignal(() => true),
    dangerTensions: tensionSignal((n) => n === "danger"),
    wants: { value: stated(c.wants) ? 1 : 0, reason: stated(c.wants) ? `wants: ${clip(c.wants, 100)}` : null },
    hasSecret: { value: c.hasSecret ? 1 : 0, reason: c.hasSecret ? "the book gives them a secret" : null },
    distrustedBy: inbound("distrustedBy"),
    dislikedBy: inbound("dislikedBy"),
    disdainedBy: inbound("disdainedBy"),
    trustedBy: inbound("trustedBy"),
    respectedBy: inbound("respectedBy"),
    fondOf: inbound("fondOf"),
    fearedBy: inbound("fearedBy"),
    distrustsOthers: { value: Math.min(hostile.length, SIGNAL_CAP), reason: hostile.length ? hostile.slice(0, 2).join(", ") : null },
    bonds: { value: Math.min(counterparts.size, BONDS_CAP), reason: counterparts.size ? `bound to ${counterparts.size} others in the book` : null },
    prominence: { value: prominence, reason: `one of the book's most named people (${c.mentions} mentions)` },
    midProminence: { value: Math.max(0, 1 - Math.abs(prominence - 0.3) / 0.3), reason: `named often enough to be known, not so often as to lead (${c.mentions} mentions)` },
  };
}

/** Why a character cannot play the role, or null if they can. */
export function exclusionOf(candidate: CastingCandidate, role: RoleSpec): string | null {
  if (candidate.dead) return "dead";
  if (role.romantic && candidate.age !== "adult") return `${candidate.age === "minor" ? "a minor" : "of unknown age"}, so not for the romantic role ${role.role}`;
  return null;
}

/** Whether the character may be cast in the role at all: nobody dead, and nobody but an adult in a romantic role. */
export const castable = (candidate: CastingCandidate, role: RoleSpec) => exclusionOf(candidate, role) === null;

const holds = (c: Condition, value: number) => (c.atLeast === undefined || value >= c.atLeast) && (c.atMost === undefined || value <= c.atMost);
const describe = (c: Condition) => `${c.signal}${c.atLeast !== undefined ? ` at least ${c.atLeast}` : ""}${c.atMost !== undefined ? ` at most ${c.atMost}` : ""}`;

/** What the pack's conditions say against a character taking the role, from their signals in the book: a required one that does not hold, a forbidden one that does. */
function conditionProblem(role: RoleSpec, seen: Record<Signal, Scored>): string | null {
  const unmet = role.conditions?.required.find((c) => !holds(c, seen[c.signal].value));
  if (unmet) return `the ${role.role} role needs ${describe(unmet)}`;
  const barred = role.conditions?.forbidden.find((c) => holds(c, seen[c.signal].value));
  return barred ? `the ${role.role} role is not for someone with ${describe(barred)}` : null;
}

/** Why the person cannot take the role by the pack's own rules (its romantic, invented-only and condition rules), or null. Code decides; no model is asked. */
export function roleProblem(material: CastingMaterial, candidate: CastingCandidate, role: RoleSpec): string | null {
  if (role.canon === false) return `the ${role.role} role is for someone invented for the story`;
  const excluded = exclusionOf(candidate, role);
  if (excluded) return `${candidate.name} is ${excluded}`;
  const mostMentions = Math.max(0, ...material.candidates.map((c) => c.mentions));
  const problem = conditionProblem(role, signalsOf(candidate, material.bonds, mostMentions));
  return problem ? `${candidate.name}: ${problem}` : null;
}

/** A moment and role where a newcomer enters the world (a seat of the world), with the people met there by name. */
export interface EntryPoint {
  id: string;
  /** The newcomer's part: "a new client at the consulting rooms". */
  role: string;
  /** The part of the book (an address) the way in stands at: nothing later is visible to a story that begins here. */
  at: string;
  text: string;
  meets: string[];
}

/**
 * The plan of a story that begins at a seat, with its protagonist's line saying how they come into the story: the seat's
 * role leads it, unless the planner's own line already names it. The role is the seat's, so code settles it, not the prompt.
 */
export function atSeat(plan: StoryPlan, entry: Pick<EntryPoint, "role">): StoryPlan {
  const first = plan.telling?.viewpoints[0];
  const role = entry.role.trim().replace(/[.!?]+$/, "");
  if (!plan.telling || !first || first.about.toLowerCase().includes(role.replace(/^(?:a|an|the)\s+/i, "").toLowerCase())) return plan;
  const about = `${role.replace(/^./, (c) => c.toUpperCase())}. ${first.about}`;
  return { ...plan, telling: { ...plan.telling, viewpoints: plan.telling.viewpoints.map((v, i) => (i === 0 ? { ...v, about: about.length <= 400 ? about : `${about.slice(0, 399).trimEnd()}…` } : v)) } };
}

/**
 * The world's entry seats as it stood at `seq`, in book order. A seat is drafted by the model from the book, and its `at` is
 * the story's cutoff: its role and its text are shown only if it cites passages and every one lies at or before that part;
 * otherwise (it cites a later passage or none, or its part cannot be read) it is "a newcomer", its part and the people it
 * meets, with no text. The people it meets go by the names the book has used by that part, and are left out until it has named them.
 */
export async function entryPointsOf(db: Db, worldId: string, seq: number | string): Promise<EntryPoint[]> {
  const { state } = await snapshotAt(db, worldId, Number(seq));
  const seats = await Promise.all(
    Object.entries(state.seats).map(async ([id, s]): Promise<EntryPoint> => {
      const lens = await worldLens(db, { worldId, seq: Number(seq), asOf: s.at }).catch(() => null);
      const reads = lens ? lens.wholly(s.passages) : false;
      const meets = lens
        ? [...new Set(s.meets.flatMap((m) => (state.entities[m] && lens.names(state.entities[m]).length > 0 ? [lens.shown(state.entities[m])] : [])))]
        : [];
      return { id, role: reads ? s.role : NEWCOMER, at: s.at, text: reads ? s.text : "", meets };
    }),
  );
  return seats.sort((a, b) => a.at.localeCompare(b.at, undefined, { numeric: true }) || a.id.localeCompare(b.id));
}

export interface RolePick {
  candidate: CastingCandidate;
  score: number;
  /** One to three sentences from the world's data. */
  reasons: string[];
}

export interface Shortlist {
  roles: { role: RoleSpec; picks: RolePick[] }[];
  excluded: { name: string; why: string }[];
}

const REASONS_MAX = 3;

/** Why a person is in the cast of a story that begins at an entry seat. */
const seatReason = (entry: EntryPoint) => `met at the way in (${entry.role})`;

/**
 * The best few characters for each role, each with the data that makes the case. A character may be shortlisted for several
 * roles. With the reader's cast policy, nobody set absent is shortlisted, nobody in the background takes a role the story
 * cannot do without, and the leads are spared the roles a pack spares them from unless the reader opted in; with an entry
 * seat, the people it meets lead the roles that allow them.
 */
export function shortlist(material: CastingMaterial, opts: { roles: RoleSpec[]; size?: number; policy?: CastSettings; entry?: EntryPoint | null }): Shortlist {
  const size = opts.size ?? 3;
  const cast = opts.policy ?? DEFAULT_CAST;
  const mostMentions = Math.max(0, ...material.candidates.map((c) => c.mentions));
  const signals = new Map(material.candidates.map((c) => [c.name, signalsOf(c, material.bonds, mostMentions)]));
  const leads = leadsOf(material);
  const presence = new Map(material.candidates.map((c) => [c.name, presenceOf(c, cast, leads)]));
  const roles = opts.roles.map((role) => {
    const met = new Set(role.seat && opts.entry ? opts.entry.meets : []);
    const picks = material.candidates
      .filter((c) => castable(c, role) && !(role.spareLeads && !optedInLeads(cast) && leads.has(c.name)))
      .filter((c) => role.canon !== false && presence.get(c.name) !== "absent" && !(role.core && presence.get(c.name) === "background") && !conditionProblem(role, signals.get(c.name)!))
      .map((candidate): RolePick => {
        const seen = signals.get(candidate.name)!;
        const parts = (Object.entries(role.weights) as [Signal, number][])
          .map(([signal, weight]) => ({ points: seen[signal].value * weight, reason: seen[signal].reason }))
          .filter((p) => p.points > 0);
        const top = parts
          .filter((p) => p.reason)
          .sort((a, b) => b.points - a.points)
          .slice(0, REASONS_MAX)
          .map((p) => p.reason!);
        const reasons = (met.has(candidate.name) ? [seatReason(opts.entry!), ...top] : top).slice(0, REASONS_MAX);
        return { candidate, score: Math.round(parts.reduce((sum, p) => sum + p.points, 0) * 100) / 100, reasons };
      })
      .filter((p) => met.has(p.candidate.name) || (p.score >= MIN_SCORE && p.reasons.length))
      .sort((a, b) => Number(met.has(b.candidate.name)) - Number(met.has(a.candidate.name)) || b.score - a.score || b.candidate.mentions - a.candidate.mentions || a.candidate.name.localeCompare(b.candidate.name))
      .slice(0, size);
    return { role, picks };
  });
  const excluded = material.candidates.flatMap((c) => {
    const reasons = [...new Set([...opts.roles.flatMap((r) => exclusionOf(c, r) ?? []), ...(presence.get(c.name) === "absent" ? ["not in this book, at the reader's wish"] : [])])];
    return reasons.length ? [{ name: c.name, why: reasons.join("; ") }] : [];
  });
  return { roles, excluded };
}

const TEXT_BUDGET = 6 * 1024;
const REASON_CAPS = [150, 110, 80, 55, 35];

/** The shortlist as a planner prompt reads it. Reasons are cut short, never candidates, until it fits 6 KB. */
export function castingText(list: Shortlist): string {
  const render = (reasonMax: number) => {
    const lines: string[] = [];
    for (const { role, picks } of list.roles) {
      lines.push(`${role.role}${role.romantic ? " (romantic)" : ""}:`);
      if (!picks.length) lines.push("- nobody in the world fits; invent someone");
      for (const p of picks) lines.push(`- ${asData(p.candidate.name)} (score ${p.score}): ${p.reasons.map((r) => asData(clip(r, reasonMax))).join("; ")}`);
    }
    const people = new Map(list.roles.flatMap((r) => r.picks.map((p) => [p.candidate.name, p.candidate] as const)));
    if (people.size) {
      lines.push("", "The people named above:");
      for (const c of people.values()) {
        const bits = [c.description && clip(c.description, reasonMax), c.traits && `traits: ${clip(c.traits, reasonMax)}`, c.speech && `speaks: ${clip(c.speech, reasonMax)}`].filter(Boolean);
        lines.push(`- ${asData(c.name)} (${c.age}, ${c.mentions} mentions)${bits.length ? `: ${bits.map((b) => asData(b as string)).join("; ")}` : ""}`);
      }
    }
    if (list.excluded.length) {
      lines.push("", "Left out:");
      for (const e of list.excluded) lines.push(`- ${asData(e.name)}: ${asData(e.why)}`);
    }
    return lines.join("\n");
  };
  for (const cap of REASON_CAPS) {
    const text = render(cap);
    if (Buffer.byteLength(text) <= TEXT_BUDGET) return text;
  }
  return render(REASON_CAPS[REASON_CAPS.length - 1]);
}

/** The bonds as a planner prompt reads them: who stands how toward whom, and the latest moment that showed it (for a judged standing, how it moved). */
export function bondsText(bonds: WorldBond[]): string {
  return bonds
    .map((b) => {
      const standings = b.standings.map((s) => `${s.axis}: ${s.word}`).join(", ");
      return `- ${asData(b.from)} toward ${asData(b.toward)}: ${asData(standings)}${b.moment ? `. Latest: ${asData(clip(b.moment, MOMENT_MAX))}` : ""}`;
    })
    .join("\n");
}

/** What the reader asked of the cast, in lines a prompt reads, naming the world's people as data; empty when they asked for nothing. */
export function choicesText(material: CastingMaterial, cast: CastSettings): string {
  const leads = leadsOf(material);
  const people = (presence: Presence) => material.candidates.filter((c) => !c.dead && presenceOf(c, cast, leads) === presence).map((c) => asData(c.name));
  const line = (label: string, presence: Presence) => (people(presence).length ? [`${label}: ${people(presence).join(", ")}`] : []);
  const leadsLine = { "leads-present": "", "leads-central": "The world's leading characters are at the centre of this book: they may take any part.", "leads-absent": "The world's leading characters are not in this book." }[cast.default];
  return [
    ...line("Featured, cast them and keep them on stage in at least half the chapters", "featured"),
    ...line("Cameo, in at most one chapter", "cameo"),
    ...line("Background, never in a part the plot turns on", "background"),
    ...line("Absent, never cast and never named", "absent"),
    ...(leadsLine ? [leadsLine] : []),
  ].join("\n");
}

/** The seat a story begins from, as a prompt reads it: the protagonist's part, the part of the book it stands at, and whom they meet. */
export function entryText(entry: EntryPoint): string {
  const sentence = (text: string) => (/[.!?…]["”’)]?$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);
  return `The protagonist enters the story as ${asData(entry.role)}.${entry.text.trim() ? ` ${asData(sentence(entry.text))}` : ""}${entry.meets.length ? ` There they meet ${entry.meets.map(asData).join(" and ")}.` : ""} The story is set at this point in the book: nothing the book tells after it has happened yet, and no one may know it.`;
}

/** A casting the planner is given: who the agent chose for which role, from the book, checked by code. */
export interface ChosenCast {
  picks: { role: string | null; name: string | null; reason: string }[];
}

/**
 * A casting as the planner's prompt reads it. The names are the world's own and the reasons are the agent's: data. A part
 * the plan's form cannot record on a cast member (`held` says which it can) is marked as a suggestion for how to use the
 * person: the person is still cast, but the part is not checked.
 */
export function chosenText(chosen: ChosenCast, held: (role: string | null) => boolean = () => true): string {
  return chosen.picks
    .map((p) => `- ${p.role ?? "no part"}${p.role && !held(p.role) ? " (a suggested part, not a role your cast records; still cast the person)" : ""}: ${p.name ? asData(p.name) : "nobody in the world fits; invent someone"}: ${asData(p.reason)}`)
    .join("\n");
}

const PICKER_PEOPLE = 12;
const PICKER_LINE = 140;

/** What the edition page lets a reader choose about a world's cast and way in, read from the world as new stories pin it: public sheet lines only. */
export async function castPickerOf(db: Db, worldId: string): Promise<CastPicker> {
  const pin = await pinFor(db, worldId);
  const material = await loadCastingMaterial(db, worldId, pin);
  const first = (text: string) => clip(text.split(/(?<=[.!?])\s/)[0] ?? text, PICKER_LINE);
  return {
    people: material.candidates
      .filter((c) => c.id && !c.dead)
      .slice(0, PICKER_PEOPLE)
      .map((c) => ({ id: c.id!, name: c.name, line: first(c.summary || c.description) })),
    seats: (await entryPointsOf(db, worldId, pin)).map((s) => ({ id: s.id, role: s.role, text: clip(s.text, PICKER_LINE), meets: s.meets })),
  };
}
