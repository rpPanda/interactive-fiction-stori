import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/src/db";
import { getPack } from "@/src/packs";
import { castProblems } from "@/src/story/book";
import { DEFAULT_CAST } from "@/src/story/cast-policy";
import { castingTask } from "@/src/story/casting-agent";
import { castingText, entryPointsOf, entryText, loadCastingMaterial, rolesOf, shortlist } from "@/src/story/casting";
import { worldText } from "@/src/story/planner";
import { StoryPlan } from "@/src/story/plan";
import { loadWorldMaterial } from "@/src/story/world";
import { applyEdits } from "@/src/world/edits";
import type { OperationBody } from "@/src/world/operations";
import { pinFor } from "@/src/world/snapshot";
import { PLAN } from "@/fixtures/stories/settlement";
import { createTestDb } from "./test-db";
import { buildSaltRoad } from "./world-fixture";

// A person the book calls Ana in its first section and the world has since renamed "Mrs. Annie Marsh": a story that begins in
// that first section calls her what the book has called her by then. The ID is who she is; the later name is one the story
// may not use. The same holds for a person the book has not named at all by then, who is not listed.
describe("a story that begins before a person gets the name the world now gives them", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  let pin: number;
  let ana: string;
  let morning: string;
  const LATER = "Mrs. Annie Marsh";

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    const w = await buildSaltRoad(db);
    worldId = w.worldId;
    ana = w.id.ana;
    morning = w.parts.morning;
    const edited = await applyEdits(
      db,
      worldId,
      [
        { kind: "entity.rename", entityId: ana, name: LATER },
        { kind: "relationship.interact", interactionId: randomUUID(), fromId: ana, towardId: w.id.stranger, at: morning, standings: [{ axis: "trust", word: "unsure" }], summary: "She keeps an eye on the stranger", passages: [`${morning}/p2`], quote: "", certainty: "stated" } as OperationBody,
        { kind: "seat.set", seatId: randomUUID(), role: "a guest at the cottage", at: morning, text: "A guest arrives.", meets: [ana], passages: [`${morning}/p1`] },
      ],
      w.actor,
    );
    expect(edited.rejected).toEqual([]);
    pin = await pinFor(db, worldId);
  });
  afterAll(async () => drop());

  it("is called by the alias the book used first in the planner's world text and the writer's material, and by her later name once the book has used it", async () => {
    const cut = await loadWorldMaterial(db, worldId, pin, { asOf: morning });
    expect(cut.characters.map((c) => c.name)).toContain("Ana");
    expect(JSON.stringify(cut)).not.toMatch(/Marsh|Annie/);
    expect(worldText(cut)).not.toMatch(/Marsh|Annie/);
    // The whole book, and a seat late enough to reach the section that uses the name, call her what the world calls her now.
    expect((await loadWorldMaterial(db, worldId, pin)).characters.map((c) => c.name)).toContain(LATER);
  });

  it("is called by the alias in the casting material, the shortlist and the bonds, keeps her ID, and lists the later name as one not to use", async () => {
    const cut = await loadCastingMaterial(db, worldId, pin, { asOf: morning });
    const person = cut.candidates.find((c) => c.id === ana)!;
    expect(person.name).toBe("Ana");
    expect(cut.candidates.map((c) => c.name)).not.toContain(LATER);
    expect(cut.later).toContain(LATER);
    expect(cut.bonds.map((b) => `${b.from}>${b.toward}`)).toContain("Ana>Stranger");
    // What a prompt is built from (the people, their sheets and the bonds) never has it; `later` and `allNames` are lists to check against, never printed.
    expect(JSON.stringify({ candidates: cut.candidates, bonds: cut.bonds })).not.toMatch(/Marsh/);
    const list = castingText(shortlist(cut, { roles: rolesOf(getPack("genre", "mystery", 1)!) }));
    expect(list).toContain("Ana");
    expect(list).not.toMatch(/Marsh|Annie/);
    expect((await loadCastingMaterial(db, worldId, pin)).candidates.find((c) => c.id === ana)?.name).toBe(LATER);

    // The later name is one no text of the story may use, and the plan's checks say so.
    const plan = StoryPlan.parse(structuredClone(PLAN));
    plan.acts[1].beats.push(`${LATER} sends for the doctor.`);
    const problems = castProblems(plan, cut, { roles: rolesOf(getPack("genre", "mystery", 1)!), policy: DEFAULT_CAST }).join("\n");
    expect(problems).toMatch(/a name the book has not used by this point in the story.*is named in chapter 2/);
    // The message tells the planner where, never the name: not the full name, not a surname alone.
    expect(problems).not.toMatch(/Marsh|Annie/);
  });

  it("gives the seat and the casting agent's task the same names", async () => {
    const [seat] = await entryPointsOf(db, worldId, pin);
    expect(seat).toMatchObject({ role: "a guest at the cottage", meets: ["Ana"] });
    expect(entryText(seat)).toContain("There they meet Ana.");
    const cut = await loadCastingMaterial(db, worldId, pin, { asOf: seat.at });
    const task = castingTask({ material: cut, pack: getPack("genre", "mystery", 1)!, policy: DEFAULT_CAST, entry: seat });
    expect(task).toContain("Ana");
    expect(task).not.toMatch(/Marsh|Annie/);
  });
});
