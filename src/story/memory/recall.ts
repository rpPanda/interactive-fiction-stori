// Recall: which recorded facts the writer gets for a chapter (plan/story-creator.md, "Context and memory").
// Filtered first by the ledger (true now, known to the protagonist), only then ranked by relevance, importance and
// recency. The weights are tuning knobs; they start by favouring importance and relevance over recency.
import type { Db } from "@/src/db";
import { sameName } from "@/src/story/plan-telling";
import { currentFacts, samePlace, type Fact, type StoryState } from "@/src/story/state";
import { cutToBytes, EMBED_LIMITS, embedTexts, nearestFacts, storeFactEmbeddings } from "./embed";

export const WEIGHTS = { relevance: 0.5, importance: 0.3, recency: 0.2 };
export const RECALL_LIMIT = 15;

/** What a fact needs of a ledger entry to be read: the chapter it was recorded in, and, for a claim since confirmed, the confirmation. */
type Entry = Fact & {
  chapter: number;
  lastKnownToProtagonist?: boolean;
  confirmed?: { chapter: number; by: string | null; evidence: string; claimedBy: string };
  disputed?: { chapter: number; by: string | null; evidence: string }[];
};

export type RecalledFact = Entry & { score: number };

/** Facts available to a caller, with protagonist knowledge kept as a hard boundary when requested. */
export const recallCandidates = (state: StoryState, known = true): Entry[] => {
  const current = currentFacts(state).filter((fact) => !known || fact.knownToProtagonist);
  if (!known) return current;
  const lastKnown = Object.values(state.facts)
    .filter((fact) => fact.kind === "object" && fact.knownToProtagonist && fact.supersededWithoutKnowledge)
    .map((fact) => ({ ...fact, lastKnownToProtagonist: true }));
  return [...current, ...lastKnown];
};

/** The unresolved setups and object states physically on this chapter's stage. */
export function requiredFactIds(state: StoryState, { place, present }: { place: string; present: string[] }): string[] {
  return recallCandidates(state)
    .filter((fact) => {
      if (!fact.knownToProtagonist || fact.says) return false;
      if (fact.kind === "setup") return true;
      if (fact.kind !== "object" || !fact.custody) return false;
      const holder = fact.custody.holder;
      return (holder !== null && present.some((name) => sameName(name, holder))) || samePlace(fact.custody.lastKnownPlace, place);
    })
    .map((fact) => fact.id);
}

/** Puts required facts first without allowing them to exceed the recall budget. */
export function prioritizeRecall<T extends { id: string }>(ranked: T[], limit: number, required: ReadonlySet<string>): T[] {
  const budget = Math.max(0, Math.floor(limit));
  const mandatory = ranked.filter((fact) => required.has(fact.id)).slice(0, budget);
  const selected = new Set(mandatory.map((fact) => fact.id));
  const rest = ranked.filter((fact) => !selected.has(fact.id));
  return [...mandatory, ...rest.slice(0, budget - mandatory.length)];
}

/** How a fact reads in a prompt. */
export const factLine = (f: Fact & { lastKnownToProtagonist?: boolean }) => {
  if (f.says) return `${f.says} says: ${f.text}`;
  if (f.kind === "belief") return `${f.holder} believes: ${f.text}`;
  if (f.kind === "setup") return `Open obligation — ${f.subject}: ${f.text}`;
  if (f.kind === "object" && f.custody) {
    const holder = f.custody.holder ? `held by ${f.custody.holder}` : "no holder established";
    const place = f.custody.lastKnownPlace ?? "not established";
    return `${f.subject}: ${f.text} [${f.custody.status}; ${holder}; last known place: ${place}]`;
  }
  return `${f.subject}: ${f.text}`;
};

/**
 * How a recalled fact reads in a prompt: the chapter's own words, which are the record, and the fact as noted from
 * them, which only indexes it. A claim not yet confirmed is what someone says, not what the chapter said ("Dr. Corder
 * says: ..."); one that has been confirmed stands on the words that confirm it, not on the account it began in.
 */
export const evidenceLine = (f: Entry) => {
  if (f.lastKnownToProtagonist) {
    return `Chapter ${f.chapter}: the protagonist last knew: “${f.quote}” (noted as ${factLine(f)})`;
  }
  if (f.says) {
    // Where a later chapter says otherwise, the claim stays a claim and the contradiction is shown beside it.
    const against = (f.disputed ?? []).map((d) => `; chapter ${d.chapter} says otherwise: “${d.evidence}”`).join("");
    return f.quote ? `Chapter ${f.chapter}: ${f.says} says: “${f.quote}” (a claim, not yet confirmed${against})` : `Chapter ${f.chapter}: ${factLine(f)} (a claim, not yet confirmed${against})`;
  }
  if (f.confirmed) return `Chapter ${f.confirmed.chapter} said: “${f.confirmed.evidence}” (noted as ${factLine(f)})`;
  return f.quote ? `Chapter ${f.chapter} said: “${f.quote}” (noted as ${factLine(f)})` : `Chapter ${f.chapter}: ${factLine(f)}`;
};

/** Embeds any current facts that have no embedding yet. */
export async function embedMissing(db: Db, storyId: string, facts: Fact[], unit: string, signal?: AbortSignal) {
  const have = new Set(
    (await db.selectFrom("story_fact_embedding").select("fact_id").where("story_id", "=", storyId).execute()).map((r) => r.fact_id),
  );
  // One request per chapter at most: facts are recorded at most MAX_NEW_FACTS a chapter, so any backlog is small,
  // and what does not fit now is embedded on the next call.
  const missing: Fact[] = [];
  let bytes = 0;
  for (const f of facts.filter((x) => !have.has(x.id))) {
    bytes += Buffer.byteLength(cutToBytes(factLine(f), EMBED_LIMITS.textBytes), "utf8");
    if (missing.length === EMBED_LIMITS.texts || bytes > EMBED_LIMITS.requestBytes) break;
    missing.push(f);
  }
  const vectors = await embedTexts(db, missing.map(factLine), unit, signal);
  if (vectors) await storeFactEmbeddings(db, storyId, missing.map((f, i) => ({ factId: f.id, embedding: vectors[i] })));
}

/**
 * The facts most worth recalling for a text (a brief, a chapter). `known` keeps to what the protagonist knows, as the
 * writer must; the contradiction check looks at everything true now.
 */
export async function recall(
  db: Db,
  storyId: string,
  state: StoryState,
  text: string,
  {
    limit = RECALL_LIMIT,
    known = true,
    required = [],
    unit,
    signal,
  }: { limit?: number; known?: boolean; required?: string[]; unit: string; signal?: AbortSignal },
): Promise<RecalledFact[]> {
  const candidates = recallCandidates(state, known);
  if (!candidates.length) return [];
  await embedMissing(db, storyId, candidates, unit, signal);
  signal?.throwIfAborted();
  const [query] = (await embedTexts(db, [text], unit, signal)) ?? [];
  signal?.throwIfAborted();
  const similarity = new Map<string, number>();
  if (query) for (const r of await nearestFacts(db, storyId, query, candidates.map((f) => f.id), candidates.length)) similarity.set(r.fact_id, Number(r.similarity));
  const now = Math.max(state.chapter, ...candidates.map((f) => f.chapter));
  const ranked = candidates
    .map((f) => ({
      ...f,
      score:
        WEIGHTS.relevance * (similarity.get(f.id) ?? 0) +
        WEIGHTS.importance * (f.importance / 3) +
        WEIGHTS.recency * (1 - (now - f.chapter) / Math.max(1, now)),
    }))
    .sort((a, b) => b.score - a.score);
  const mandatory = new Set([...required, ...candidates.filter((f) => f.kind === "setup" && !f.says).map((f) => f.id)]);
  return prioritizeRecall(ranked, limit, mandatory);
}

/** Recalled facts as the writer reads them: oldest first, so the latest word on anything comes last. */
export const inChapterOrder = <F extends { chapter: number; confirmed?: { chapter: number } }>(facts: F[]) => [...facts].sort((a, b) => (a.confirmed?.chapter ?? a.chapter) - (b.confirmed?.chapter ?? b.chapter));
