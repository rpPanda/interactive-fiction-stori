import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { earlierVersions, factsPrompt, judgePrompt } from "@/src/builder/facts/prompt";
import { mergeFacts, type Candidate } from "@/src/builder/facts/run";
import { apply, replay, type WorldState } from "@/src/world/reducer";

// The merge on synthetic proposals: parts are "w/<n>", paragraphs "w/<n>/p<m>".
const [ann, ben, mill, quay, lane] = Array.from({ length: 5 }, () => randomUUID());
const entities: [string, "character" | "place", string][] = [
  [ann, "character", "Ann"],
  [ben, "character", "Ben"],
  [mill, "place", "the mill"],
  [quay, "place", "the quay"],
  [lane, "place", "the lane"],
];
const empty = replay(
  entities.map(([entityId, entityKind, name], i) => ({
    id: randomUUID(),
    seq: i + 1,
    layer: "extracted" as const,
    actor: "t",
    proposalId: null,
    body: { kind: "entity.add" as const, entityId, entityKind, name, description: "", aliases: [], sourceDivisions: [] },
  })),
);
const held = (state: WorldState, body: Parameters<typeof apply>[1]["body"]) => apply(state, { id: randomUUID(), seq: state.seq + 1, layer: "extracted", actor: "t", proposalId: null, body });
const position = (at: string, passage?: string): [number, number] => [Number(at.split("/")[1]), Number(passage?.split("/p")[1] ?? 0)];
const passage = (at: string, n = 1) => `w/${at.split("/")[1]}/p${n}`;
const fact = (subjectId: string, link: string, objectId: string, at: string, passages = [passage(at)]) => ({ kind: "fact.state" as const, factId: randomUUID(), subjectId, link, objectId, at, until: null, says: null, certainty: "stated" as const, status: "accepted" as const, note: "", passages, quote: "" });

const candidate = (op: object, kind: "fact" | "event", status: Candidate["status"] = "accepted"): Candidate =>
  ({
    id: randomUUID(),
    unit: { offset: 0 } as Candidate["unit"],
    callId: "",
    status,
    reason: null,
    found: 0,
    change: "holds",
    proposal: { kind, claim: "", raw: {} as never, unitLabel: "", checks: { quote: "found", names: null, judge: null }, op },
  }) as Candidate;
const stay = (subjectId: string, link: string, objectId: string, at: string) => candidate(fact(subjectId, link, objectId, at), "fact");
const event = (at: string, participants: string[], placeId: string | null, extra: { told?: "now" | "recalled"; status?: Candidate["status"] } = {}) =>
  candidate({ kind: "event.add", eventId: randomUUID(), at, summary: "Something happens.", participants, placeId, told: extra.told ?? "now", after: null, placed: false, passages: [passage(at, 2)], quote: "" }, "event", extra.status);
const until = (c: Candidate) => (c.proposal.op as { until: string | null }).until;

describe("stays closed by events", () => {
  it("ends an is-at stay when an event puts the person elsewhere, and keeps the event's passage with it", () => {
    const atMill = stay(ann, "located_at", mill, "w/1");
    mergeFacts([atMill, event("w/4", [ann, ben], quay)], empty, position);
    expect(atMill.proposal.op).toMatchObject({ until: "w/4", passages: ["w/1/p1", "w/4/p2"] });
  });

  const outside = held(empty, fact(mill, "part_of", quay, "w/1"));
  it.each([
    ["a home is not left by going out", () => [stay(ann, "lives_at", mill, "w/1"), event("w/4", [ann], lane)], empty],
    ["a doubted event shows nothing", () => [stay(ann, "located_at", mill, "w/1"), event("w/4", [ann], lane, { status: "flagged" })], empty],
    ["a recalled event is not where they are", () => [stay(ann, "located_at", mill, "w/1"), event("w/4", [ann], lane, { told: "recalled" })], empty],
    ["an event with no place puts no one anywhere", () => [stay(ann, "located_at", mill, "w/1"), event("w/4", [ann], null)], empty],
    ["an event at the same place", () => [stay(ann, "located_at", mill, "w/1"), event("w/4", [ann], mill)], empty],
    ["someone else's event", () => [stay(ann, "located_at", mill, "w/1"), event("w/4", [ben], lane)], empty],
    ["the mill is part of the quay: one home, told wider", () => [stay(ann, "located_at", mill, "w/1"), event("w/4", [ann], quay)], outside],
    ["the quay holds the mill: one home, told closer", () => [stay(ann, "located_at", quay, "w/1"), event("w/4", [ann], mill)], outside],
    ["the stay is told again in the part of the event", () => [stay(ann, "located_at", mill, "w/1"), stay(ann, "located_at", mill, "w/4"), event("w/4", [ann], lane)], empty],
    ["the stay begins in the part of the event", () => [stay(ann, "located_at", mill, "w/4"), event("w/4", [ann], lane)], empty],
  ] as [string, () => Candidate[], WorldState][])("leaves the stay open: %s", (_, make, state) => {
    const [first, ...rest] = make();
    mergeFacts([first, ...rest], state, position);
    expect(until(first)).toBeNull();
  });

  it("starts a new stretch when the stay is told again after the event", () => {
    const first = stay(ann, "located_at", mill, "w/1");
    const again = stay(ann, "located_at", mill, "w/6");
    mergeFacts([first, again, event("w/4", [ann], quay)], empty, position);
    expect(until(first)).toBe("w/4");
    expect(again.proposal.mergedInto).toBeUndefined();
    expect(until(again)).toBeNull();
  });

  it("revises a stay the world holds on the event's own proposal, and lets an event the world holds end this run's stay", () => {
    const factId = randomUUID();
    const dinner = event("w/4", [ann], quay);
    const { revisions } = mergeFacts([dinner], held(empty, { ...fact(ann, "located_at", mill, "w/1"), factId }), position);
    expect(revisions).toEqual([{ op: expect.objectContaining({ kind: "fact.revise", factId, until: "w/4" }), proposalId: dinner.id }]);

    const call = held(empty, { kind: "event.add", eventId: randomUUID(), at: "w/3", summary: "Ben calls.", participants: [ben], placeId: quay, told: "now", after: null, placed: false, passages: ["w/3/p1"], quote: "" });
    const benAtMill = stay(ben, "located_at", mill, "w/1");
    // Nothing the world holds is revised on the word of an event the world holds: a run only changes what it can account for.
    expect(mergeFacts([benAtMill], call, position).revisions).toEqual([]);
    expect(until(benAtMill)).toBe("w/3");
    const heldStay = held(call, fact(ben, "located_at", mill, "w/1"));
    expect(mergeFacts([], heldStay, position).revisions).toEqual([]);
  });
});

describe("the facts prompt", () => {
  it("asks for departures from version 3 and keeps version 2 readable for a re-merge of an older run", () => {
    const [v2] = earlierVersions(factsPrompt);
    expect([factsPrompt.version, v2.version]).toEqual([3, 2]);
    expect(factsPrompt.system).toMatch(/Departures:.*located_at.*"ends"/);
    expect(v2.system).not.toContain("Departures:");
    expect(factsPrompt.system.replace(/\n- Departures:[^\n]*/, "")).toBe(v2.system);
    expect(earlierVersions(judgePrompt)).toEqual([]);
  });
});
