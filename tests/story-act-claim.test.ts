// claimAct takes an act's plan for one run (src/story/showrunner/work.ts). Its lease test is an OR, so the conditions that scope the
// claim to one act must cover the whole OR: an act whose lease ran out elsewhere in the database is no claim of this act.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { claimAct } from "@/src/story/showrunner/work";
import { createStory } from "@/src/story/store";
import { createTestDb } from "./test-db";

let db: Db;
let drop: () => Promise<void>;

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
});
afterAll(async () => {
  await drop();
});

/** A story with its act 2 row as given (a run's lease, or none for a finished act). */
async function storyWithAct(status: "queued" | "running" | "done", lease: Date | null, attempts: number) {
  const worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: `Claim world ${worldId}` }).execute();
  const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
  const token = status === "running" ? randomUUID() : null;
  await db
    .insertInto("story_act_plan")
    .values({ story_id: storyId, act: 2, status, attempts, lease_until: lease, lease_token: token, planned_at: status === "done" ? new Date() : null })
    .execute();
  return { storyId, token };
}

const rowOf = (storyId: string) => db.selectFrom("story_act_plan").selectAll().where("story_id", "=", storyId).where("act", "=", 2).executeTakeFirstOrThrow();

describe("claiming an act's plan", () => {
  it("does not claim a finished act while another story's act has an expired lease, and changes no other row", async () => {
    const other = await storyWithAct("running", new Date(Date.now() - 60_000), 1);
    const finished = await storyWithAct("done", null, 1);

    expect(await claimAct(db, finished.storyId, 2)).toBeNull();

    expect(await rowOf(other.storyId)).toMatchObject({ status: "running", attempts: 1, lease_token: other.token });
    expect(await rowOf(finished.storyId)).toMatchObject({ status: "done", attempts: 1, lease_token: null });
  });

  it("claims its own queued act as the first try, and leaves another story's expired lease alone", async () => {
    const expired = await storyWithAct("running", new Date(Date.now() - 60_000), 1);
    const queued = await storyWithAct("queued", null, 0);

    expect(await claimAct(db, queued.storyId, 2)).toMatchObject({ attempt: 1 });
    expect(await rowOf(expired.storyId)).toMatchObject({ status: "running", attempts: 1, lease_token: expired.token });
  });

  it("still takes over an act whose own lease has run out", async () => {
    const lapsed = await storyWithAct("running", new Date(Date.now() - 60_000), 1);

    const claim = await claimAct(db, lapsed.storyId, 2);

    expect(claim).toMatchObject({ attempt: 2 });
    expect(claim?.token).not.toBe(lapsed.token);
  });
});
