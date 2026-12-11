import { embedMany } from "ai";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { currentBudget } from "@/src/llm/budget";
import { admitUsd, isRejected, recordCall } from "@/src/llm/meter";
import { EMBEDDING_MODEL, embeddingModel } from "@/src/llm/providers";
import { currentKeyScope } from "@/src/llm/scope";
import { limitFromEnv, reservedSpend, siteSpend } from "@/src/llm/spend";

/**
 * Limits per embedding request, in UTF-8 bytes (a token is at least one byte): a text is cut to `textBytes`, which
 * keeps it under the model's 8,191 tokens, and the request's texts together may not pass `requestBytes`.
 */
export const EMBED_LIMITS = { texts: 200, textBytes: 8_000, requestBytes: 200_000, attempts: 2 };
/** The most one embedTexts call can cost: a full request on every attempt, at $0.02 per million tokens. */
export const EMBED_MAX_USD = (EMBED_LIMITS.attempts * EMBED_LIMITS.requestBytes * 0.02) / 1e6;

/** A text cut to at most `bytes` UTF-8 bytes, on a character boundary. */
export function cutToBytes(text: string, bytes: number): string {
  if (Buffer.byteLength(text, "utf8") <= bytes) return text;
  let used = 0;
  let end = 0;
  for (const ch of text) {
    used += Buffer.byteLength(ch, "utf8");
    if (used > bytes) break;
    end += ch.length;
  }
  return text.slice(0, end);
}

/**
 * Embeds texts in one request, each attempt logged in model_call like every other call. Null if both attempts failed, or
 * if the embedding would be paid by the site's key for a reader whose own key pays for the rest (an Anthropic or OpenCode
 * key cannot embed) and the site's monthly limit has less room than one call can cost. On a reader's own OpenAI key under
 * a budget, every attempt is admitted against it first, as callStructured admits its attempts. `purpose` names the stage and
 * prompt the attempts are recorded under, so each caller's spend is attributed to it.
 */
export async function embedTexts(
  db: Db,
  texts: string[],
  unit: string,
  signal?: AbortSignal,
  purpose: { stage: string; promptId: string } = { stage: "story-memory", promptId: "story.embed" },
): Promise<number[][] | null> {
  if (!texts.length) return [];
  const values = texts.map((t) => cutToBytes(t, EMBED_LIMITS.textBytes));
  if (values.length > EMBED_LIMITS.texts || Buffer.byteLength(values.join(""), "utf8") > EMBED_LIMITS.requestBytes) {
    throw new Error(`an embedding request holds at most ${EMBED_LIMITS.texts} texts and ${EMBED_LIMITS.requestBytes} bytes`);
  }
  const scope = currentKeyScope();
  const month = scope && scope.provider !== "openai" ? limitFromEnv("STORY_MONTHLY_USD") : null;
  if (month !== null && month - (await siteSpend(db, "month")) - (await reservedSpend(db)) < EMBED_MAX_USD) return null;
  // On the reader's own key every budget in force counts it; on the site's key only a run's own cap does.
  const payer = scope?.provider === "openai" ? "reader" : "site";
  const budget = currentBudget();
  for (let attempt = 1; attempt <= EMBED_LIMITS.attempts && !signal?.aborted; attempt++) {
    const admission = await admitUsd(budget, EMBED_MAX_USD / EMBED_LIMITS.attempts, payer);
    try {
      const started = performance.now();
      let embeddings: number[][] | null = null;
      let tokens: number | undefined;
      let error: string | null = null;
      let embedder: ReturnType<typeof embeddingModel> | undefined;
      let sent = false;
      let rejected = false;
      try {
        embedder = embeddingModel();
        sent = true;
        const result = await embedMany({ model: embedder.model, values, maxRetries: 0, abortSignal: signal, telemetry: { functionId: purpose.promptId, recordInputs: false, recordOutputs: false } });
        embeddings = result.embeddings;
        tokens = result.usage.tokens;
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        rejected = isRejected(e);
      }
      const usage =
        tokens === undefined
          ? undefined
          : {
              inputTokens: tokens,
              outputTokens: 0,
              totalTokens: tokens,
              inputTokenDetails: { noCacheTokens: tokens, cacheReadTokens: 0, cacheWriteTokens: 0 },
              outputTokenDetails: { textTokens: 0, reasoningTokens: 0 },
            };
      // A request that went out and came back with no usage (a timeout, a dropped connection) may still have been billed:
      // it is charged what was reserved for it, so the run's cap does not lend that headroom out again.
      const chargeUsd = sent ? admission.chargeUsd(EMBEDDING_MODEL, usage, rejected) : undefined;
      const { costUsd } = await recordCall(db, {
        stage: purpose.stage,
        unit,
        promptId: purpose.promptId,
        promptVersion: 1,
        choice: { provider: embedder?.provider ?? "openai", model: EMBEDDING_MODEL, reasoningEffort: null, keyOwner: embedder?.keyOwner ?? null, languageModel: null as never },
        request: { system: "", prompt: `${values.length} texts` },
        rawOutput: null,
        parsed: undefined,
        finishReason: embeddings ? "stop" : null,
        usage,
        chargeUsd,
        latencyMs: Math.round(performance.now() - started),
        attempt,
        fallbackUsed: false,
        error,
      });
      admission.settle(costUsd);
      if (embeddings) return embeddings;
    } finally {
      admission.release();
    }
  }
  return null;
}

/** Stores fact embeddings, keeping any already stored. */
export async function storeFactEmbeddings(db: Db, storyId: string, rows: { factId: string; embedding: number[] }[]) {
  if (!rows.length) return;
  await db
    .insertInto("story_fact_embedding")
    .values(rows.map((r) => ({ story_id: storyId, fact_id: r.factId, model: EMBEDDING_MODEL, embedding: `[${r.embedding.join(",")}]` })))
    .onConflict((oc) => oc.columns(["story_id", "fact_id"]).doNothing())
    .execute();
}

/** Of the given facts, the stored ones nearest a text's embedding, with their cosine similarity. */
export async function nearestFacts(db: Db, storyId: string, embedding: number[], factIds: string[], limit: number) {
  if (!factIds.length) return [];
  const vector = `[${embedding.join(",")}]`;
  return db
    .selectFrom("story_fact_embedding")
    .select(["fact_id", sql<number>`1 - (embedding <=> ${vector}::vector)`.as("similarity")])
    .where("story_id", "=", storyId)
    .where("fact_id", "in", factIds)
    .orderBy(sql`embedding <=> ${vector}::vector`)
    .limit(limit)
    .execute();
}
