import { describe, expect, it } from "vitest";
import { WORLD_CLOSED } from "@/src/publishing/messages";
import { askStatusFailure } from "@/app/books/Books";
import { READ_POLL_NOTICE } from "@/app/t/[slug]/read/Reader";
import { askStatusError } from "@/app/w/[world]/Another";

describe("reader polling errors", () => {
  it("maps returned world-page action errors to their message", () => {
    expect(askStatusError({ error: WORLD_CLOSED })).toBe(WORLD_CLOSED);
    expect(askStatusError(null)).toBe("That request could not be found. Try again to submit it.");
    expect(askStatusError({ status: "planning", startedAt: new Date() })).toBeNull();
  });

  it("maps returned ask errors in Your books and keeps planning failures distinct", () => {
    expect(askStatusFailure({ error: WORLD_CLOSED })).toBe(WORLD_CLOSED);
    expect(askStatusFailure(null)).toBe("This request could not be found.");
    expect(askStatusFailure({ status: "failed", startedAt: new Date() })).toBe("It could not be planned.");
    expect(askStatusFailure({ status: "planning", startedAt: new Date() })).toBeNull();
  });

  it("tells the reader a read could not be refreshed without treating it as a closed or failed story", () => {
    expect(READ_POLL_NOTICE).toContain("could not be refreshed");
    expect(READ_POLL_NOTICE).toContain("will try again");
    expect(READ_POLL_NOTICE).toContain("place is kept");
  });
});
