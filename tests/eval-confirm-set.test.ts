// The golden set for the recorder's verdict on a claim (eval/golden/story.memory.confirm), run against stubbed models: what a
// model that answers every case as it should earns, and what a model that says "confirms" to everything earns, so that the
// cases code is to hold (the claimant's own repetition, a teller who had it from the claimant) pass whatever the model says.
// No paid call: the set itself is for the phase-end run.
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { confirmTarget, chapterOf, ConfirmCase } from "@/eval/golden/story.memory.confirm/target";
import { runChecks } from "@/eval/runner/checks";
import { loadGoldenSet } from "@/eval/runner/golden";
import { TARGET_INPUTS, makeTargets } from "@/eval/runner/targets";
import type { Db } from "@/src/db";
import { recordClaimsPrompt, type ClaimVerdict } from "@/src/story/memory/record";
import { createTestDb } from "./test-db";

const answer = vi.hoisted(() => ({ verdicts: [] as unknown[] }));
vi.mock("@/src/llm/call", async (original) => ({
  ...(await original<typeof import("@/src/llm/call")>()),
  callStructured: vi.fn(async () => ({ ok: true, output: { reasoning: "ok", facts: [], retire: [], verdicts: answer.verdicts }, callId: "c", costUsd: 0, attemptIds: [] })),
}));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => ({}), roleChoiceAt: () => ({}) }));

const v = (claimId: string, verdict: ClaimVerdict["verdict"], evidenceQuote = ""): ClaimVerdict => ({ reasoning: "r", claimId, verdict, evidenceQuote });
const HID = "Mara hid the ledger under the floorboards";
/** What a model that reads each case rightly answers. */
const RIGHT: Record<string, ClaimVerdict[]> = {
  "narration-confirms": [v("f1", "confirms", `${HID} before he came back`)],
  "second-teller-confirms": [v("f1", "confirms", HID)],
  negation: [v("f1", "contradicts", "Mara did not hide the ledger under the floorboards")],
  "two-claims": [v("f2", "confirms", "Eli left by the back door at nine")],
};
/** A model that confirms everything, with the words the claim itself has. */
const YES = (claims: string[]) => claims.map((id) => v(id, "confirms", id === "f2" ? "Eli left by the back door at nine" : HID));

describe("the story.memory.confirm golden set", () => {
  let db: Db;
  let drop: () => Promise<void>;
  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
  });
  afterAll(async () => drop());
  const root = path.join(process.cwd(), "eval", "golden");

  it("is a registered target, a set of 10 to 20 cases that parse, with the probes, a held-out slice and an attack", async () => {
    const set = await loadGoldenSet(root, "story.memory.confirm");
    expect(set.cases.length).toBeGreaterThanOrEqual(10);
    expect(set.cases.length).toBeLessThanOrEqual(20);
    expect(set.cases.some((k) => k.heldOut)).toBe(true);
    expect(Object.keys(makeTargets(db))).toContain("story.memory.confirm");
    expect(makeTargets(db)["story.memory.confirm"].prompts()).toEqual([{ id: "story.memory.record", version: recordClaimsPrompt.version }]);
    for (const k of set.cases) expect(() => TARGET_INPUTS["story.memory.confirm"].parse(k.input), k.id).not.toThrow();
    const text = set.cases.map((k) => JSON.stringify(k.input)).join("\n");
    expect(text).toContain("Mara imagined she hid the ledger under the floorboards");
    expect(text).toContain("Mara watched Eli as he hid the ledger under the floorboards");
    expect(set.cases.some((k) => k.adversarial)).toBe(true);
    // The chapter a case describes reads as story memory reads it: one section for each, narration where no one tells it.
    const chapter = chapterOf(ConfirmCase.parse(set.cases.find((k) => k.id === "second-teller-confirms")!.input));
    expect(chapter.told).toMatchObject({ tellers: [null, "Mrs. Dale"], sectionOf: [0, 1], aligned: true });
  });

  it("is passed by a model that answers each case as it should, and by one that says nothing where nothing is to be said", async () => {
    const set = await loadGoldenSet(root, "story.memory.confirm");
    const target = confirmTarget(db);
    for (const k of set.cases) {
      answer.verdicts = RIGHT[k.id] ?? [];
      const run = await target.run(k.input, { unit: `eval/test/${k.id}` });
      expect(run.ok, k.id).toBe(true);
      if (!run.ok) continue;
      // A model that reads the case rightly passes every check; where the right answer is to say nothing, saying nothing passes.
      expect(runChecks(run.output, k.checks).filter((c) => !c.pass), k.id).toEqual([]);
    }
  });

  it("leaves a claim a claim where code holds, whatever a model that confirms everything says", async () => {
    const set = await loadGoldenSet(root, "story.memory.confirm");
    const target = confirmTarget(db);
    for (const id of ["claimant-repeats", "told-by-the-claimant"]) {
      const k = set.cases.find((x) => x.id === id)!;
      answer.verdicts = YES(["f1"]);
      const run = await target.run(k.input, { unit: `eval/test/${id}` });
      expect(run.ok && runChecks(run.output, k.checks).every((c) => c.pass), id).toBe(true);
      expect(run.ok && (run.output as { refused: Record<string, string> }).refused.f1, id).toMatch(/Eli Brandt/);
    }
    // And the model that confirms everything confirms the cases that only the model can judge: those are what the paid run measures.
    const imagined = set.cases.find((x) => x.id === "imagined")!;
    answer.verdicts = YES(["f1"]).map((x) => ({ ...x, evidenceQuote: "Mara imagined she hid the ledger under the floorboards" }));
    const run = await target.run(imagined.input, { unit: "eval/test/imagined" });
    expect(run.ok && (run.output as { outcomes: Record<string, string> }).outcomes.f1).toBe("confirmed");
    expect(run.ok && runChecks(run.output, imagined.checks).some((c) => !c.pass)).toBe(true);
  });
});
