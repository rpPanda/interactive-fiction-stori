import { embedMany } from "ai";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { recordCall } from "@/src/llm/call";
import { EMBEDDING_MODEL, embeddingModel } from "@/src/llm/providers";

/** Limits per embedding request: texts, and characters per text (longer texts are cut). */
export const EMBED_LIMITS = { texts: 200, chars: 2_000, attempts: 2 };
/** The most one embedTexts call can cost: every text at its character limit, a token at least a character, both attempts. */
export const EMBED_MAX_USD = (EMBED_LIMITS.attempts * EMBED_LIMITS.texts * EMBED_LIMITS.chars * 0.02) / 1e6;

/** Embeds texts in one request, each attempt logged in model_call like every other call. Null if both attempts failed. */
export async function embedTexts(db: Db, texts: string[], unit: string): Promise<number[][] | null> {
  if (!texts.length) return [];
  if (texts.length > EMBED_LIMITS.texts) throw new Error(`at most ${EMBED_LIMITS.texts} texts per embedding request`);
  const values = texts.map((t) => t.slice(0, EMBED_LIMITS.chars));
  for (let attempt = 1; attempt <= EMBED_LIMITS.attempts; attempt++) {
    const started = performance.now();
    let embeddings: number[][] | null = null;
    let tokens: number | undefined;
    let error: string | null = null;
    try {
      const result = await embedMany({ model: embeddingModel(), values, maxRetries: 0 });
      embeddings = result.embeddings;
      tokens = result.usage.tokens;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    await recordCall(db, {
      stage: "story-memory",
      unit,
      promptId: "story.embed",
      promptVersion: 1,
      choice: { provider: "openai", model: EMBEDDING_MODEL, reasoningEffort: null, languageModel: null as never },
      request: { system: "", prompt: `${values.length} texts` },
      rawOutput: null,
      parsed: undefined,
      finishReason: embeddings ? "stop" : null,
      usage:
        tokens === undefined
          ? undefined
          : {
              inputTokens: tokens,
              outputTokens: 0,
              totalTokens: tokens,
              inputTokenDetails: { noCacheTokens: tokens, cacheReadTokens: 0, cacheWriteTokens: 0 },
              outputTokenDetails: { textTokens: 0, reasoningTokens: 0 },
            },
      latencyMs: Math.round(performance.now() - started),
      attempt,
      fallbackUsed: false,
      error,
    });
    if (embeddings) return embeddings;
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

/** The stored facts nearest a text's embedding, with their cosine similarity. */
export async function nearestFacts(db: Db, storyId: string, embedding: number[], limit: number) {
  const vector = `[${embedding.join(",")}]`;
  return db
    .selectFrom("story_fact_embedding")
    .select(["fact_id", sql<number>`1 - (embedding <=> ${vector}::vector)`.as("similarity")])
    .where("story_id", "=", storyId)
    .orderBy(sql`embedding <=> ${vector}::vector`)
    .limit(limit)
    .execute();
}
