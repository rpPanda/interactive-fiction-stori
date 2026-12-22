import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { rejectFlagged } from "@/src/builder/extract/review";
import { earlierVersions, factsPrompt } from "@/src/builder/facts/prompt";
import { remergeFacts, undoRemerge } from "@/src/builder/facts/remerge";
import { extractFacts, type FactProposal } from "@/src/builder/facts/run";
import { endStays } from "@/src/builder/facts/stays";
import { applyEdits, currentState, undoBody } from "@/src/world/edits";
import { appendOperations } from "@/src/world/log";
import { writeProjections } from "@/src/world/projection";
import { createTestDb } from "./test-db";

// The model, canned: chapter 1 gives a narrated fact, a fact Agnes tells of herself, and a claim the judge doubts. Each
// call is stored like a real one, so a re-merge can find it.
vi.mock("@/src/llm/call", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/src/llm/call")>();
  const canned = (promptId: string, input: { cast?: string[]; paragraphs?: string[]; items?: { claim: string }[] }) => {
    const ref = (name: string) => input.cast?.find((l) => l.includes(`| ${name} |`))?.split(" | ")[0] ?? "";
    if (promptId === "facts.judge") return { verdicts: input.items!.map((item, i) => ({ item: i + 1, verdict: item.claim.includes("works for") ? "partly" : "supports", reason: "canned" })) };
    if (promptId === "knowledge.extract") return { notes: "", knowledge: [] };
    if (promptId === "facts.stays") {
      // Chapter 3 (the Gull sails) ends the first stay listed; the question is empty elsewhere.
      const ended = input.paragraphs?.[0]?.includes("By morning the Gull") ? [{ stay: "s1", paragraphs: [1], quote: "By morning the Gull had sailed from Quell Harbour" }] : [];
      return { notes: "", ended };
    }
    if (!input.paragraphs?.[0]?.includes("harbour steps")) return { notes: "", events: [], facts: [] };
    const fact = (subject: string, link: string, object: string, says: string, paragraph: number, quote: string) => ({
      subject: ref(subject),
      link,
      object: ref(object),
      change: "holds",
      says: says ? ref(says) : "",
      certainty: "stated",
      paragraphs: [paragraph],
      quote,
    });
    return {
      notes: "",
      events: [],
      facts: [
        fact("Agnes Pell", "lives_at", "the Blue Lantern", "", 1, "where Agnes Pell kept the ledgers and the lamps alike"),
        fact("Agnes Pell", "lives_at", "the Blue Lantern", "", 2, "Mrs. Pell opened it herself"),
        fact("Agnes Pell", "knows", "Captain Harrow", "Agnes Pell", 2, "You are late, Harrow"),
        fact("Captain Harrow", "employed_by", "Agnes Pell", "Agnes Pell", 2, "You are late, Harrow"),
      ],
    };
  };
  return {
    ...actual,
    callStructured: async (ctx: import("@/src/llm/call").CallContext, prompt: import("@/src/llm/call").PromptModule<unknown, unknown>, input: never) => {
      const output = canned(prompt.id, input);
      const { id } = await actual.recordCall(ctx.db, {
        runId: ctx.runId,
        stage: ctx.stage,
        unit: ctx.unit,
        promptId: prompt.id,
        promptVersion: prompt.version,
        choice: { provider: "test", model: "canned", reasoningEffort: null, languageModel: null as never },
        request: { system: prompt.system, prompt: prompt.render(input), schemaName: prompt.schemaName },
        rawOutput: JSON.stringify(output),
        parsed: output,
        finishReason: "stop",
        usage: undefined,
        ceilingUsd: 0,
        latencyMs: 1,
        attempt: 1,
        fallbackUsed: false,
        error: null,
      });
      return { ok: true, output, callId: id, costUsd: 0, attemptIds: [id] };
    },
  };
});

describe("facts re-merge", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let workId: string;
  const worldId = randomUUID();
  const [harrow, pell, lantern, harbour] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const add = (entityId: string, entityKind: "character" | "place", name: string, aliases: string[]) => ({
    body: { kind: "entity.add" as const, entityId, entityKind, name, description: "", aliases, sourceDivisions: [] },
    layer: "extracted" as const,
    actor: "survey",
  });
  const cast = [add(harrow, "character", "Captain Harrow", ["Harrow"]), add(pell, "character", "Agnes Pell", ["Mrs. Pell", "Agnes"]), add(lantern, "place", "the Blue Lantern", [])];
  const newWorld = async (id: string) => {
    await db.insertInto("world").values({ id, name: "remerge" }).execute();
    await db.insertInto("world_source").values({ world_id: id, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
  };

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    ({ workId } = await ingestBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" }));
    await newWorld(worldId);
    await appendOperations(db, worldId, cast);
    await writeProjections(db, worldId);
  });
  afterAll(async () => drop());

  it("closes a stay the book ends off-page, from the part's own words, and leaves the rest open", async () => {
    const world = randomUUID();
    await newWorld(world);
    await appendOperations(db, world, cast);
    await writeProjections(db, world);
    await extractFacts(db, { worldId: world });
    const stay = Object.values((await currentState(db, world)).facts).find((f) => f.link === "lives_at")!;
    expect(stay.until).toBeNull();
    // The stay is listed in chapter 3 only if it holds there; the canned reader ends it from the passage it quotes.
    const report = await endStays(db, { worldId: world });
    expect(report.ended.accepted).toBe(1);
    expect(Object.values((await currentState(db, world)).facts).find((f) => f.link === "lives_at")?.until).toMatch(/lantern-keepers\/3$/);
    // A second run finds nothing more to close.
    expect((await endStays(db, { worldId: world })).ended.accepted).toBe(0);
  });

  it("keeps every effect of a candidate it keeps: a fact a kept candidate made stays when the fact it ended was edited", async () => {
    const world = randomUUID();
    const atHarbour = randomUUID();
    await newWorld(world);
    // Agnes is first said to live at the harbour; the run's later finding moves her to the Blue Lantern, ending that.
    await appendOperations(db, world, [
      ...cast,
      add(harbour, "place", "the harbour", []),
      { body: { kind: "fact.state", factId: atHarbour, subjectId: pell, link: "lives_at", objectId: harbour, at: "the-lantern-keepers/1", until: null, says: null, certainty: "stated", status: "accepted", note: "", passages: ["the-lantern-keepers/1/p1"], quote: "" }, layer: "extracted", actor: "test" },
    ]);
    await writeProjections(db, world);
    const { runId } = await extractFacts(db, { worldId: world });
    const moved = Object.entries((await currentState(db, world)).facts).find(([, f]) => f.objectId === lantern)!;
    expect((await currentState(db, world)).facts[atHarbour].until).toBe("the-lantern-keepers/1");
    const ended = (await currentState(db, world)).facts[atHarbour];
    await applyEdits(db, world, [{ kind: "fact.revise", factId: atHarbour, ...ended, note: "Checked by hand." }], "builder:test");
    const dry = await remergeFacts(db, { worldId: world, runId, dryRun: true });
    expect(dry.changes.fact).toEqual({ added: 0, removed: 0, revised: 0 });
    await remergeFacts(db, { worldId: world, runId });
    expect((await currentState(db, world)).facts[moved[0]]).toEqual(moved[1]);
  });

  it("re-merges a run whose facts calls were made with an earlier version of the prompt", async () => {
    const world = randomUUID();
    await newWorld(world);
    await appendOperations(db, world, cast);
    await writeProjections(db, world);
    const { runId } = await extractFacts(db, { worldId: world });
    const [v2] = earlierVersions(factsPrompt);
    const calls = await db.selectFrom("model_call").select(["id", "request"]).where("run_id", "=", runId).where("prompt_id", "=", factsPrompt.id).execute();
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      const request = { ...(c.request as object), system: v2.system };
      await db.updateTable("model_call").set({ prompt_version: 2, request: JSON.stringify(request) }).where("id", "=", c.id).execute();
    }
    const dry = await remergeFacts(db, { worldId: world, runId, dryRun: true });
    expect(dry.changes.fact).toEqual({ added: 0, removed: 0, revised: 0 });
  });

  it("refuses to re-merge a run after retention removed the stored call text", async () => {
    const world = randomUUID();
    await newWorld(world);
    await appendOperations(db, world, cast);
    await writeProjections(db, world);
    const { runId } = await extractFacts(db, { worldId: world });
    const proposal = await db
      .selectFrom("proposal")
      .select("model_call_id")
      .where("run_id", "=", runId)
      .where("model_call_id", "is not", null)
      .executeTakeFirstOrThrow();
    await db
      .updateTable("model_call")
      .set({ request: JSON.stringify({}), raw_output: null, parsed: null })
      .where("id", "=", proposal.model_call_id!)
      .execute();

    await expect(remergeFacts(db, { worldId: world, runId })).rejects.toThrow("text removed by retention; re-running costs money");
  });

  it("decides a run again from its stored calls, keeps people's decisions and edits, and undoes whole", async () => {
    const { runId } = await extractFacts(db, { worldId });
    const proposals = async () => {
      const rows = await db.selectFrom("proposal").select(["id", "status", "reason", "payload"]).where("run_id", "=", runId).execute();
      const by = (claim: string) => rows.find((r) => (r.payload as unknown as FactProposal).claim.includes(claim) && !(r.payload as unknown as FactProposal).mergedInto)!;
      const again = rows.find((r) => (r.payload as unknown as FactProposal).mergedInto)!;
      return { lives: by("lives at"), again, knows: by("knows"), works: by("works for") };
    };
    const first = await proposals();
    const factId = (r: { payload: unknown }) => ((r.payload as FactProposal).op as { factId: string }).factId;
    // Agnes's own account counts as told, with her as its source; the doubted claim waits for a person.
    expect((await currentState(db, worldId)).facts[factId(first.knows)]).toMatchObject({ says: null, toldBy: pell });
    expect(first.works.status).toBe("flagged");

    expect((first.again.payload as unknown as FactProposal).mergedInto).toBe(factId(first.lives));

    // A person rejects the doubted claim and removes the narrated fact, found twice. Then the world goes back to what
    // older code did: Agnes's account held back for review, its record never made.
    expect(await rejectFlagged(db, worldId, first.works.id)).toBe(true);
    await applyEdits(db, worldId, [{ kind: "fact.remove", factId: factId(first.lives) }], "builder:test");
    await appendOperations(db, worldId, [{ body: { kind: "fact.remove", factId: factId(first.knows) }, layer: "extracted", actor: "facts", proposalId: first.knows.id }]);
    const older = { ...(first.knows.payload as unknown as FactProposal), op: { ...((first.knows.payload as unknown as FactProposal).op as object), says: pell, note: "" } };
    delete (older.op as { toldBy?: string }).toldBy;
    await db.updateTable("proposal").set({ status: "flagged", reason: "the quote names neither party", payload: JSON.stringify(older) }).where("id", "=", first.knows.id).execute();
    await writeProjections(db, worldId);

    const dry = await remergeFacts(db, { worldId, runId, dryRun: true });
    // Neither finding of the removed fact makes it again.
    expect(dry).toMatchObject({ changes: { fact: { added: 1, removed: 0, revised: 0 } }, proposals: { "flagged -> accepted": 1 }, kept: 2, carried: 1 });
    expect((await currentState(db, worldId)).facts[factId(first.knows)]).toBeUndefined();

    const done = await remergeFacts(db, { worldId, runId });
    const after = await currentState(db, worldId);
    expect(after.facts[factId(first.knows)]).toMatchObject({ says: null, toldBy: pell });
    expect(Object.values(after.facts).filter((f) => f.link === "lives_at")).toEqual([]);
    const now = await proposals();
    expect([now.knows.status, now.works.status, now.works.reason]).toEqual(["accepted", "rejected", first.works.reason && `Rejected by the builder (flagged: ${first.works.reason})`]);
    expect((await remergeFacts(db, { worldId, runId, dryRun: true })).proposals).toEqual({});

    // Undone whole, never batch by batch, and never over a decision made since.
    expect(done.seqs).toHaveLength(1);
    await expect(undoBody(db, worldId, done.seqs[0])).rejects.toThrow(/undone whole/);
    await db.updateTable("proposal").set({ reason: "decided since" }).where("id", "=", first.knows.id).execute();
    await expect(undoRemerge(db, worldId, done.id)).rejects.toThrow(/decided since/);
    await db.updateTable("proposal").set({ reason: null }).where("id", "=", first.knows.id).execute();
    await undoRemerge(db, worldId, done.id);
    expect((await currentState(db, worldId)).facts[factId(first.knows)]).toBeUndefined();
    expect((await proposals()).knows).toMatchObject({ status: "flagged", reason: "the quote names neither party" });
    await expect(undoRemerge(db, worldId, done.id)).rejects.toThrow(/already undone/);
  });
});
