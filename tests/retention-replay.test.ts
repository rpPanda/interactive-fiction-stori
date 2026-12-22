import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { callOrReuse } from "@/src/builder/extract/common";
import { runSurvey } from "@/src/builder/survey/run";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import type { PromptModule } from "@/src/llm/call";
import { surveyPrompt } from "@/src/builder/survey/prompt";
import { createTestDb } from "./test-db";

let db: Db;
let drop: () => Promise<void>;
const worldId = randomUUID();

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  const { workId } = await ingestBook(db, {
    raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"),
    rightsBasis: "public_domain_us",
  });
  await db.insertInto("world").values({ id: worldId, name: "Retention reuse test" }).execute();
  await db.insertInto("world_source").values({
    world_id: worldId,
    work_id: workId,
    publication_order: 0,
    in_world_order: 0,
  }).execute();
});

afterAll(async () => {
  await drop?.();
});

const callRow = (runId: string, values: { id: string; unit: string; promptId: string; promptVersion: number }) => ({
  id: values.id,
  run_id: runId,
  stage: "survey",
  unit: values.unit,
  prompt_id: values.promptId,
  prompt_version: values.promptVersion,
  provider: "stub",
  model: "stub-model",
  settings: JSON.stringify({}),
  request_sha256: randomUUID().replaceAll("-", "").padEnd(64, "0"),
  request: JSON.stringify({}),
  raw_output: null,
  parsed: null,
  cost_usd: "0.000000",
  latency_ms: 1,
  attempt: 1,
  fallback_used: false,
  error: null,
});

describe("retention-scrubbed call reuse", () => {
  it("stops stored builder-call reuse instead of falling through to a paid call", async () => {
    const runId = randomUUID();
    await db.insertInto("builder_run").values({ id: runId, world_id: worldId, stage: "stored-call", params: JSON.stringify({}) }).execute();
    const prompt: PromptModule<{ text: string }, { answer: string }> = {
      id: "retention.test",
      version: 1,
      system: "Answer briefly.",
      schemaName: "retention-test",
      schema: z.object({ answer: z.string() }),
      render: ({ text }) => text,
    };
    await db.insertInto("model_call").values(callRow(runId, {
      id: randomUUID(),
      unit: "unit-1",
      promptId: prompt.id,
      promptVersion: prompt.version,
    })).execute();

    await expect(
      callOrReuse({ db, stage: "survey", tier: "small", runId, unit: "unit-1" }, prompt, { text: "private prompt" }, [runId]),
    ).rejects.toThrow("text removed by retention; re-running costs money");
  });

  it("stops survey reuse when the prior window's text was scrubbed", async () => {
    const runId = randomUUID();
    await db.insertInto("builder_run").values({ id: runId, world_id: worldId, stage: "survey", params: JSON.stringify({}) }).execute();
    await db.insertInto("model_call").values(callRow(runId, {
      id: randomUUID(),
      unit: "window:0",
      promptId: surveyPrompt.id,
      promptVersion: surveyPrompt.version,
    })).execute();

    await expect(runSurvey(db, { worldId, reuseRunId: runId })).rejects.toThrow("text removed by retention; re-running costs money");
  });
});
