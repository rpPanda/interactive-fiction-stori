// The front page's "you" is printed before a word of the story is read, so it may hold nothing the story keeps for later.
import { describe, expect, it } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { checkYou } from "@/src/story/you";

describe("the line that puts a reader in a story", () => {
  it("takes a plain one, and refuses one that repeats what the story keeps for later", () => {
    const you = { who: "a clerk", where: "in a harbour town", now: "The lamp by the door has gone out.", act: "Light the lamp" };
    expect(checkYou(PLAN, { ...you, act: "Light the lamp." })).toEqual({ ok: true, you });
    expect(checkYou(PLAN, { ...you, now: PLAN.threads[0].answer.details[0].text })).toMatchObject({ ok: false });
    expect(checkYou(PLAN, { ...you, who: "a clerk who has worked at the harbour office for nineteen years" })).toMatchObject({ ok: false });
  });
});
