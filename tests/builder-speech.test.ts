import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/src/db";
import { draftSpeechSamples, speechBackfillPlan } from "@/src/builder/speech/run";
import { loadParagraphs } from "@/src/builder/material/cite";
import type { ModelChoice } from "@/src/llm/providers";
import { loadSpeechSamples } from "@/src/story/world";
import { SPEECH_SAMPLES_SHEET_TEXT } from "@/src/story/speech-samples";
import { getDerived } from "@/src/viewer/derived";
import { getSheet } from "@/src/viewer/people";
import { worldEntity } from "@/src/agents/tools/world";
import { applyEdits, currentState } from "@/src/world/edits";
import { appendOperations } from "@/src/world/log";
import { ALL_SHEET_FIELDS } from "@/src/world/operations";
import { pinFor } from "@/src/world/snapshot";
import { ensureReaderWorld } from "@/src/world/reader-world";
import { createTestDb } from "./test-db";
import { buildSaltRoad, buildWorld, para, part } from "./world-fixture";

const EARLY = "“Mrs. Pell kept the harbour lamps burning until the last cart rolled home.”";
const LATER = "“The Gull sailed without her captain before the morning bell could ring.”";
const OTHER = "“I keep each account dry, and every question safe until the morning bell.”";

const modelFor = (output: unknown) => {
  const usage = { inputTokens: { total: 900, noCache: 900, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify(output) }],
      finishReason: { unified: "stop" as const, raw: undefined },
      usage,
      warnings: [],
    }),
  });
};

const choiceFor = (languageModel: MockLanguageModelV4): ModelChoice => ({
  provider: "openai",
  model: "gpt-6-luna",
  reasoningEffort: "low",
  transport: "openai-compatible",
  keyOwner: null,
  languageModel,
});

describe("checked speech samples", () => {
  let db: Db;
  let drop: () => Promise<void>;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
  });
  afterAll(async () => {
    await drop();
  });

  it("stores exact source paragraphs once, preserves the choice on a rerun, and respects pins and entry seats", async () => {
    const world = await buildWorld(db);
    for (const [address, text] of [[para(1, 1), EARLY], [para(1, 2), OTHER], [para(3, 1), LATER]] as const) {
      await db.updateTable("block").set({ text }).where("address", "=", address).execute();
    }
    const speechLine = { kind: "sheet.set" as const, entityId: world.id.agnes, field: "speech", text: "Dry and exact.", passages: [para(1, 1), para(3, 1)] };
    const unmarkedSamples = { kind: "sheet.set" as const, entityId: world.id.harrow, field: "samples", text: "Unchecked sample note.", passages: [para(1, 1)] };
    const savedSpeech = await applyEdits(db, world.worldId, [speechLine, unmarkedSamples], world.actor);
    expect(savedSpeech.rejected).toEqual([]);
    expect(ALL_SHEET_FIELDS).not.toContain("samples");
    const beforeSamplesPin = await pinFor(db, world.worldId);
    expect((await loadSpeechSamples(db, world.worldId, beforeSamplesPin, {})).size).toBe(0);

    const plan = await speechBackfillPlan(db, world.worldId);
    expect(plan.characters).toBeGreaterThan(0);
    expect(plan.windows).toBeGreaterThan(0);

    const firstModel = modelFor({
      samples: [{ speakerId: world.id.agnes, address: para(1, 1), paragraph: EARLY }],
    });
    const first = await draftSpeechSamples(db, {
      worldId: world.worldId,
      choice: choiceFor(firstModel),
    });
    expect(first.report.failedWindows).toEqual([]);
    expect(first.report.written, JSON.stringify(first.report)).toBeGreaterThan(0);
    const afterFirst = await currentState(db, world.worldId);
    expect(afterFirst.sheets[world.id.agnes]?.speech).toEqual({ text: speechLine.text, passages: speechLine.passages });
    expect(afterFirst.sheets[world.id.agnes]?.samples).toEqual({ text: SPEECH_SAMPLES_SHEET_TEXT, passages: [para(1, 1)] });
    const firstPin = await pinFor(db, world.worldId);

    const changed = await appendOperations(db, world.worldId, [
      {
        body: { kind: "sheet.set", entityId: world.id.agnes, field: "speech", text: "A more recent voice description.", passages: [para(1, 2)] },
        layer: "extracted",
        actor: "derive",
      },
    ]);
    expect(changed.rejected).toEqual([]);

    const secondModel = modelFor({
      samples: [{ speakerId: world.id.agnes, address: para(1, 2), paragraph: OTHER }],
    });
    await draftSpeechSamples(db, {
      worldId: world.worldId,
      choice: choiceFor(secondModel),
      reuseRunIds: [first.runId],
    });
    expect(secondModel.doGenerateCalls).toHaveLength(0);

    const restoredPin = await pinFor(db, world.worldId);
    const restored = await loadSpeechSamples(db, world.worldId, restoredPin, {});
    expect(restored.get("Agnes Pell")).toEqual([EARLY]);

    const curated = await applyEdits(
      db,
      world.worldId,
      [{ kind: "sheet.set", entityId: world.id.agnes, field: "speech", text: "Dry and exact.", passages: [para(1, 1), para(3, 1)] }],
      world.actor,
    );
    expect(curated.rejected).toEqual([]);
    await appendOperations(db, world.worldId, [
      { body: { kind: "sheet.set", entityId: world.id.harrow, field: "samples", text: SPEECH_SAMPLES_SHEET_TEXT, passages: [para(3, 1)] }, layer: "extracted", actor: "speech" },
    ]);
    const latestPin = await pinFor(db, world.worldId);
    const partOne = part(1);
    expect((await loadSpeechSamples(db, world.worldId, firstPin, {})).get("Agnes Pell")).toEqual([EARLY]);
    expect((await loadSpeechSamples(db, world.worldId, latestPin, {})).get("Agnes Pell")).toEqual([EARLY]);
    expect([...(await loadSpeechSamples(db, world.worldId, latestPin, {})).values()].flat()).toContain(LATER);
    expect([...(await loadSpeechSamples(db, world.worldId, latestPin, { asOf: partOne })).entries()]).toEqual([["Agnes Pell", [EARLY]]]);

    const readerWorld = await ensureReaderWorld(db, `anon_${"3".repeat(32)}`, world.worldId);
    expect(
      (await loadSpeechSamples(db, world.worldId, readerWorld.baseSeq, {
        readerWorldId: readerWorld.id,
        readerWorldOps: 0,
      })).get("Agnes Pell"),
    ).toEqual([EARLY]);

    const worldView = await worldEntity(db, { worldId: world.worldId, seq: latestPin }, "Agnes Pell");
    expect(worldView).not.toHaveProperty("error");
    if (!("error" in worldView)) expect(worldView.sheet).not.toHaveProperty("samples");
    expect((await getSheet(db, world.worldId, world.id.agnes)).sheet).not.toHaveProperty("samples");
    expect((await getDerived(db, world.worldId)).sheets[world.id.agnes]).not.toHaveProperty("samples");
  });

  it("stores successful windows when another window fails", async () => {
    const world = await buildSaltRoad(db, 30);
    const paragraphs = await loadParagraphs(db, world.worldId);
    for (const paragraph of paragraphs) {
      await db.updateTable("block").set({ text: OTHER }).where("address", "=", paragraph.address).execute();
    }
    expect((await speechBackfillPlan(db, world.worldId)).windows).toBeGreaterThan(1);
    const selected = paragraphs[16]!;
    const usage = { inputTokens: { total: 900, noCache: 900, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };
    const flakyModel = new MockLanguageModelV4({
      doGenerate: async ({ prompt }) => {
        if (JSON.stringify(prompt).includes("Window 1 of")) throw new Error("synthetic window failure");
        return {
          content: [{ type: "text" as const, text: JSON.stringify({ samples: [{ speakerId: world.id.ana, address: selected.address, paragraph: OTHER }] }) }],
          finishReason: { unified: "stop" as const, raw: undefined },
          usage,
          warnings: [],
        };
      },
    });
    const result = await draftSpeechSamples(db, { worldId: world.worldId, choice: choiceFor(flakyModel) });

    expect(result.report.failedWindows).toHaveLength(1);
    expect(result.report.failedWindows[0]).toContain("speech window 1");
    expect(result.report.written).toBeGreaterThan(0);
    const pin = await pinFor(db, world.worldId);
    expect((await loadSpeechSamples(db, world.worldId, pin, {})).get("Ana")).toEqual([OTHER]);
  });

  it("does not call the model for windows without a sampleable paragraph", async () => {
    const world = await buildWorld(db);
    const paragraphs = await loadParagraphs(db, world.worldId);
    for (const paragraph of paragraphs) {
      await db.updateTable("block").set({ text: "The keeper tended the lamps before the harbour closed for the evening." }).where("address", "=", paragraph.address).execute();
    }
    const model = modelFor({ samples: [] });

    expect((await speechBackfillPlan(db, world.worldId)).windows).toBe(0);
    const result = await draftSpeechSamples(db, { worldId: world.worldId, choice: choiceFor(model) });
    expect(result.report.windows).toBe(0);
    expect(model.doGenerateCalls).toHaveLength(0);
  });
});
