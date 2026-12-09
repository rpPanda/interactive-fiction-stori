// Casting from a world: who in it could play each role in a story, scored in code from the character sheets, tensions and bonds.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { AXES, type Axis, type TensionSnapshot } from "@/src/world/operations";
import { loadInteractions, standingsOver, type InteractionRow } from "@/src/viewer/relationships";
import { interactionsAt, snapshotAt, topEntities } from "@/src/world/snapshot";
import { asData } from "./untrusted";
import { CHARACTERS } from "./world";

export type Age = "adult" | "minor" | "unknown";

export interface CastingCandidate {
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
}

export interface CastingMaterial {
  candidates: CastingCandidate[];
  bonds: WorldBond[];
  /** Every active character's name in the world, not only the candidates: an invented person may take none of them. */
  allNames?: string[];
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

async function snapshotSource(db: Db, worldId: string, seq: number): Promise<CastingSource> {
  const snapshot = await snapshotAt(db, worldId, seq);
  const { state, mentions } = snapshot;
  const text = (id: string, field: string) => state.sheets[id]?.[field]?.text ?? null;
  const rows = topEntities(snapshot, "character", CHARACTERS).map((e) => ({
    id: e.id,
    name: e.name,
    description: e.description,
    mention_count: mentions[e.id] ?? 0,
    summary: text(e.id, "summary"),
    age: text(e.id, "age"),
    status: text(e.id, "status"),
    traits: text(e.id, "traits"),
    wants: text(e.id, "wants"),
    fears: text(e.id, "fears"),
    speech: text(e.id, "speech"),
    has_secret: Boolean(state.sheets[e.id]?.secrets),
  }));
  return {
    rows,
    tensions: Object.values(state.tensions),
    nameOf: (id) => state.entities[id]?.name,
    interactions: await interactionsAt(db, snapshot),
    everyone: Object.values(state.entities).filter((e) => e.status === "active" && e.kind === "character").map((e) => e.name),
  };
}

/**
 * The world's most-named active characters with their sheets (never the secrets), tensions, and the bonds among them,
 * as the world stood at `seq` (what a story pinned), or from the live projection when no seq is given.
 */
export async function loadCastingMaterial(db: Db, worldId: string, seq?: number | string | null): Promise<CastingMaterial> {
  const { rows, tensions, nameOf, interactions, everyone } = seq == null ? await liveSource(db, worldId) : await snapshotSource(db, worldId, Number(seq));

  const candidates = rows.map((r): CastingCandidate => {
    const text = (value: string | null) => (value ?? "").trim();
    return {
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
    return {
      from: ids.get(fromId)!,
      toward: ids.get(towardId)!,
      standings: AXES.flatMap((axis) => (now[axis] ? [{ axis, word: now[axis] }] : [])),
      moment: pair[pair.length - 1].summary.slice(0, MOMENT_MAX),
    };
  });
  return { candidates, bonds, allNames: everyone };
}

/** The bonds where both ends are among the names, in both directions. */
export function bondsAmong(material: Pick<CastingMaterial, "bonds">, names: string[]): WorldBond[] {
  const set = new Set(names);
  return material.bonds.filter((b) => set.has(b.from) && set.has(b.toward));
}

type Signal =
  | "darkTensions"
  | "tensions"
  | "dangerTensions"
  | "wants"
  | "hasSecret"
  | "distrustedBy"
  | "dislikedBy"
  | "disdainedBy"
  | "trustedBy"
  | "respectedBy"
  | "fondOf"
  | "fearedBy"
  | "distrustsOthers"
  | "bonds"
  | "prominence"
  | "midProminence";

export interface RoleSpec {
  role: string;
  /** A romantic role is never cast with a minor or a character of unknown age. */
  romantic: boolean;
  /** The world's leading characters (its most-mentioned) are not cast against the book: never the culprit, the false suspect or the pressure. */
  spareLeads?: boolean;
  /** Points each unit of a signal adds to a character's score for the role. */
  weights: Partial<Record<Signal, number>>;
}

/** The roles of a mystery. The weights are the whole of the scoring: change them here. */
export const MYSTERY_ROLES: RoleSpec[] = [
  { role: "culprit", romantic: false, spareLeads: true, weights: { darkTensions: 2, hasSecret: 2, wants: 1, distrustedBy: 1, dislikedBy: 1, disdainedBy: 1 } },
  { role: "false-suspect", romantic: false, spareLeads: true, weights: { distrustedBy: 1.5, tensions: 1.5, dislikedBy: 1, wants: 1 } },
  { role: "ally", romantic: false, weights: { trustedBy: 2, respectedBy: 1.5, fondOf: 1, prominence: 2 } },
  { role: "pressure", romantic: false, spareLeads: true, weights: { fearedBy: 2, dangerTensions: 2, distrustsOthers: 1.5 } },
  { role: "witness", romantic: false, weights: { bonds: 0.5, midProminence: 2 } },
];

/** How many of the most-mentioned characters count as the world's leads. */
const LEADS = 3;
const SIGNAL_CAP = 3;
const BONDS_CAP = 6;
const MIN_SCORE = 1;
const DARK = new Set(["grievance", "debt", "secret", "rivalry"]);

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
    `party to ${article(t.nature)} ${t.nature}${t.with.length ? ` with ${t.with.join(" and ")}` : ""}: ${clip(t.stake, STAKE_MAX)}`;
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

/** The best few characters for each role, each with the data that makes the case. A character may be shortlisted for several roles. */
export function shortlist(material: CastingMaterial, opts: { roles: RoleSpec[]; size?: number }): Shortlist {
  const size = opts.size ?? 3;
  const mostMentions = Math.max(0, ...material.candidates.map((c) => c.mentions));
  const signals = new Map(material.candidates.map((c) => [c.name, signalsOf(c, material.bonds, mostMentions)]));
  const leads = new Set((material.candidates.length > LEADS * 3 ? [...material.candidates] : []).sort((a, b) => b.mentions - a.mentions).slice(0, LEADS).map((c) => c.name));
  const roles = opts.roles.map((role) => {
    const picks = material.candidates
      .filter((c) => castable(c, role) && !(role.spareLeads && leads.has(c.name)))
      .map((candidate): RolePick => {
        const seen = signals.get(candidate.name)!;
        const parts = (Object.entries(role.weights) as [Signal, number][])
          .map(([signal, weight]) => ({ points: seen[signal].value * weight, reason: seen[signal].reason }))
          .filter((p) => p.points > 0);
        const reasons = parts
          .filter((p) => p.reason)
          .sort((a, b) => b.points - a.points)
          .slice(0, REASONS_MAX)
          .map((p) => p.reason!);
        return { candidate, score: Math.round(parts.reduce((sum, p) => sum + p.points, 0) * 100) / 100, reasons };
      })
      .filter((p) => p.score >= MIN_SCORE && p.reasons.length)
      .sort((a, b) => b.score - a.score || b.candidate.mentions - a.candidate.mentions || a.candidate.name.localeCompare(b.candidate.name))
      .slice(0, size);
    return { role, picks };
  });
  const excluded = material.candidates.flatMap((c) => {
    const reasons = [...new Set(opts.roles.flatMap((r) => exclusionOf(c, r) ?? []))];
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

/** The bonds as a planner prompt reads them: who stands how toward whom, and the latest moment that showed it. */
export function bondsText(bonds: WorldBond[]): string {
  return bonds
    .map((b) => {
      const standings = b.standings.map((s) => `${s.axis}: ${s.word}`).join(", ");
      return `- ${asData(b.from)} toward ${asData(b.toward)}: ${asData(standings)}${b.moment ? `. Latest: ${asData(clip(b.moment, MOMENT_MAX))}` : ""}`;
    })
    .join("\n");
}
