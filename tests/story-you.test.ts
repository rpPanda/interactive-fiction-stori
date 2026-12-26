// The front page's "you" is printed before a word of the story is read, so it may hold nothing the story keeps for later.
import { describe, expect, it } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { checkYou } from "@/src/story/you";

describe("the line that puts a reader in a story", () => {
  it("takes a plain one, and refuses one that repeats what the story keeps for later", () => {
    const who = "a clerk in a harbour town";
    expect(checkYou(PLAN, { who: `${who}.`, now: "The letter in your hand is not signed." })).toEqual({ ok: true, you: { who, now: "The letter in your hand is not signed." } });
    expect(checkYou(PLAN, { who, now: PLAN.threads[0].answer.details[0].text })).toMatchObject({ ok: false });
  });
});
