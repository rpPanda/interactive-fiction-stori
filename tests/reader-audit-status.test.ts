import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WORLD_CLOSED } from "@/src/publishing/messages";
import { askStatusFailure } from "@/app/books/Books";
import { isCurrentMissingRecheckAttempt, READ_MISSING_STORY_NOTICE, READ_POLL_NOTICE, UnavailableEdition } from "@/app/t/[slug]/read/Reader";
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

  it("lets only the newest missing-story recheck release its guard", () => {
    expect(isCurrentMissingRecheckAttempt(1, 2)).toBe(false);
    expect(isCurrentMissingRecheckAttempt(2, 2)).toBe(true);
  });

  it("gives a missing edition a neutral Your books exit", () => {
    const html = renderToStaticMarkup(createElement(UnavailableEdition));
    expect(html).toContain(READ_MISSING_STORY_NOTICE);
    expect(html).toContain("<article");
    expect(html).not.toContain("<header");
    expect(html).not.toContain("<h1");
    expect(html).toContain('href="/books"');
    expect(html).toContain('id="unavailable-edition-exit"');
    expect(html).toContain(">Your books</a>");
    expect(html).not.toContain("owner");
    expect(html).not.toContain("removed");
  });
});
