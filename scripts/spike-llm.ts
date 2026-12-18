// Provider spike (W1 task 2): one strict structured call and one streamed text call.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { readFile } from "node:fs/promises";
import { streamText } from "ai";
import { createDb } from "@/src/db";
import { startTelemetry } from "@/src/telemetry";
import { callStructured, providerOptionsFor, recordCall } from "@/src/llm/call";
import { admitCall, tokenBound } from "@/src/llm/meter";
import { modelsFor } from "@/src/llm/providers";
import { SurveyOutput, surveyPrompt } from "@/src/builder/survey/prompt";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const stopTelemetry = startTelemetry("edition-of-one-spike");
  const db = createDb();
  try {
    const raw = (await readFile("fixtures/books/gutenberg-1661.txt", "utf8")).replace(/\r\n/g, "\n");
    const start = raw.indexOf("\nI. A SCANDAL IN BOHEMIA\n");
    const end = raw.indexOf("\nII. THE RED-HEADED LEAGUE\n");
    const text = raw.slice(start, end).trim();

    const structured = await callStructured({ db, stage: "spike", tier: "strong", unit: "spike/1" }, surveyPrompt, {
      workTitle: "The Adventures of Sherlock Holmes",
      windowIndex: 0,
      windowCount: 1,
      divisionLabels: ["I. A SCANDAL IN BOHEMIA"],
      text,
    });
    if (!structured.ok) throw new Error(`structured call failed: ${structured.error}`);
    const reparsed = SurveyOutput.parse(structured.output);
    console.log(`structured: ${reparsed.entities.length} entities, cost $${structured.costUsd?.toFixed(5)}`);
    for (const e of reparsed.entities) console.log(`  ${e.kind.padEnd(9)} ${e.importance.padEnd(9)} ${e.name} [${e.aliases.join(" | ")}]`);

    const choice = modelsFor("small").primary;
    const system = "You write short literary prose.";
    const prompt = "Write one paragraph of about 120 words: a lodger climbs a London stair at night, in 1888.";
    // The stream below is sent with no output cap, so this ceiling is an estimate.
    const admission = await admitCall(undefined, choice.model, tokenBound(system, prompt), 1_000);
    const started = performance.now();
    let firstChunkMs: number | null = null;
    let chunks = 0;
    const stream = streamText({ model: choice.languageModel, system, prompt, providerOptions: providerOptionsFor(choice), maxRetries: 0 });
    for await (const part of stream.textStream) {
      if (firstChunkMs === null && part.length > 0) firstChunkMs = Math.round(performance.now() - started);
      chunks += 1;
    }
    const usage = await stream.usage;
    const finishReason = await stream.finishReason;
    const text2 = await stream.text;
    const { costUsd } = await recordCall(db, {
      stage: "spike",
      unit: "spike/stream",
      promptId: "spike.stream",
      promptVersion: 1,
      choice,
      request: { system, prompt },
      rawOutput: text2,
      parsed: undefined,
      finishReason,
      usage,
      ceilingUsd: admission.ceilingUsd,
      latencyMs: Math.round(performance.now() - started),
      attempt: 1,
      fallbackUsed: false,
      error: null,
    });
    console.log(
      `stream: ${chunks} chunks, first text after ${firstChunkMs} ms, ${usage.inputTokens} in / ${usage.outputTokens} out, finish ${finishReason}, cost $${costUsd?.toFixed(5)}`,
    );
    console.log(text2);

    const rows = await db
      .selectFrom("model_call")
      .select(["prompt_id", "model", "input_tokens", "cached_input_tokens", "output_tokens", "reasoning_tokens", "cost_usd", "latency_ms", "error"])
      .where("stage", "=", "spike")
      .orderBy("created_at")
      .execute();
    console.table(rows);
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
