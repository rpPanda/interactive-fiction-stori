// The end of a finished book (R4): the next title in the same world first, tonight's titles and Your books always, and the one
// question an owner is asked. The saver's order, failure and retry are checked as plain functions; the browser run checks the pause,
// focus and the requests themselves.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { answerSaver, askedStory, BoundEdition, type AnswerStatus, type MilestoneSend, type ReadingAnswer } from "@/app/t/[slug]/read/Reader";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import type { After, ReadTitle } from "@/lib/read-title";

const STORY = "019b1234-5678-7abc-8def-0123456789ab";
const TITLE: ReadTitle = {
  slug: "the-fog-ledger-1a2b3c4d",
  title: "The Fog Ledger",
  genre: "mystery",
  world: null,
  cast: [],
  chapterOne: null,
  sampleOpening: null,
  defaultName: "a reader",
  defaultTone: "wry",
  retired: false,
  live: true,
  viewpoint: null,
};
const NEXT: NonNullable<After["next"]> = {
  slug: "the-lamplighters-ledger-9e8d7c6b",
  world: "Sherlock Holmes’s London",
  cover: { slug: "the-lamplighters-ledger-9e8d7c6b", title: "The Lamplighter’s Ledger", hook: "", question: "", genre: "mystery" },
  lead: "A short story, ready now.",
};
const view = {
  target: 1,
  chapters: [{ number: 1, title: "One", last: true, paragraphs: [], complete: true, choices: [], chosen: null }],
  ending: null,
  people: {},
};

function endScreen(props: { after?: After; askAnother?: string; samples?: boolean } = {}) {
  return renderToStaticMarkup(
    createElement(BoundEdition, {
      title: TITLE,
      samples: props.samples ?? false,
      samplePaths: {},
      view,
      ending: { tone: "hopeful", line: "It came right.", epilogue: [] },
      name: "Reader",
      look: PUBLISHED_KITS.holmes,
      frontispiece: null,
      end: "The end.",
      headingRef: { current: null },
      after: props.after,
      askAnother: props.askAnother,
    }),
  );
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function recordingSaver(results: MilestoneSend[] = []) {
  const sent: ReadingAnswer[] = [];
  const statuses: AnswerStatus[] = [];
  const answers = answerSaver(
    async (answer) => {
      sent.push(answer);
      return results.shift() ?? "ok";
    },
    (status) => statuses.push(status),
  );
  return { answers, sent, statuses };
}

describe("the ending's next actions", () => {
  it("names the next title in the same world first, to its back cover, with tonight's titles and Your books beside it", () => {
    const html = endScreen({ after: { next: NEXT, yours: null } });
    expect(html).toContain(`href="/t/${NEXT.slug}"`);
    expect(html).toContain("Read next: The Lamplighter’s Ledger");
    expect(html.indexOf("Read next:")).toBeLessThan(html.indexOf("Browse tonight’s titles"));
    expect(html).toContain('href="/books"');
    expect(html).not.toContain(`href="/t/${TITLE.slug}"`);
  });

  it("offers tonight's titles and Your books when no other title is in the world", () => {
    const html = endScreen({ after: { next: null, yours: null } });
    expect(html).not.toContain("Read next:");
    expect(html).toContain("Browse tonight’s titles");
    expect(html).toContain("Your books, where this one now stands finished");
  });
});

describe("would you read another?", () => {
  it("is asked of an owner after the ways on, with Yes, Maybe and No unpressed", () => {
    const html = endScreen({ after: { next: null, yours: null }, askAnother: STORY });
    expect(html.indexOf("Would you read another?")).toBeGreaterThan(html.indexOf("Your books, where this one now stands finished"));
    for (const answer of ["Yes", "Maybe", "No"]) expect(html).toContain(`aria-pressed="false">${answer}</button>`);
  });

  it("is not asked where no owner's live edition is open, nor in a sample", () => {
    expect(endScreen({ after: { next: null, yours: null } })).not.toContain("Would you read another?");
    expect(endScreen({ samples: true, askAnother: STORY })).not.toContain("Would you read another?");
  });
});

describe("saving an answer", () => {
  it("sends a press once, and sends nothing for the answer already kept", async () => {
    const { answers, sent, statuses } = recordingSaver();
    await answers.choose("yes");
    await answers.choose("yes");
    expect(sent).toEqual(["yes"]);
    expect(statuses).toEqual(["saving", "saved", "saved"]);
  });

  it("sends a correction made while an answer is in flight after it, so the last press is the one kept", async () => {
    const sent: ReadingAnswer[] = [];
    const statuses: AnswerStatus[] = [];
    const waiting: Array<(result: MilestoneSend) => void> = [];
    const answers = answerSaver(
      (answer) => {
        sent.push(answer);
        return new Promise<MilestoneSend>((resolve) => waiting.push(resolve));
      },
      (status) => statuses.push(status),
    );
    const first = answers.choose("yes");
    void answers.choose("no");
    expect(sent).toEqual(["yes"]);
    waiting.shift()?.("ok");
    await settle();
    expect(sent).toEqual(["yes", "no"]);
    waiting.shift()?.("ok");
    await first;
    expect(statuses).toEqual(["saving", "saved"]);
  });

  it("sends a press queued behind an answer that fails in flight, so the last press is still sent", async () => {
    const sent: ReadingAnswer[] = [];
    const statuses: AnswerStatus[] = [];
    const waiting: Array<(result: MilestoneSend) => void> = [];
    const answers = answerSaver(
      (answer) => {
        sent.push(answer);
        return new Promise<MilestoneSend>((resolve) => waiting.push(resolve));
      },
      (status) => statuses.push(status),
    );
    const first = answers.choose("yes");
    void answers.choose("no");
    waiting.shift()?.("unknown");
    await settle();
    expect(sent).toEqual(["yes", "no"]);
    waiting.shift()?.("ok");
    await first;
    expect(statuses).toEqual(["saving", "saved"]);
  });

  it("sends the next press even of the answer kept before an uncertain failure", async () => {
    const { answers, sent, statuses } = recordingSaver(["ok", "unknown"]);
    await answers.choose("yes");
    await answers.choose("no");
    await answers.choose("yes");
    expect(sent).toEqual(["yes", "no", "yes"]);
    expect(statuses).toEqual(["saving", "saved", "saving", "failed", "saving", "saved"]);
  });

  it("keeps the answer already held when a later one is refused, so pressing that one sends nothing", async () => {
    const { answers, sent, statuses } = recordingSaver(["ok", "rejected"]);
    await answers.choose("yes");
    await answers.choose("no");
    await answers.choose("yes");
    expect(sent).toEqual(["yes", "no"]);
    expect(statuses).toEqual(["saving", "saved", "saving", "failed", "saved"]);
  });

  it("reports a failed save, and choosing the same answer again sends it again", async () => {
    const { answers, sent, statuses } = recordingSaver(["unknown", "ok"]);
    await answers.choose("maybe");
    expect(statuses).toEqual(["saving", "failed"]);
    await answers.choose("maybe");
    expect(sent).toEqual(["maybe", "maybe"]);
    expect(statuses).toEqual(["saving", "failed", "saving", "saved"]);
  });

  it("sends a correction of a kept answer as a request of its own", async () => {
    const { answers, sent, statuses } = recordingSaver();
    await answers.choose("yes");
    await answers.choose("no");
    expect(sent).toEqual(["yes", "no"]);
    expect(statuses.at(-1)).toBe("saved");
  });
});

describe("the question names only a story the server confirms this viewer owns", () => {
  const asking = { storyId: STORY, viewer: "account-b", eligible: true };

  it("asks nothing of a signed-in viewer on sign-in alone, nor for an edition another account's ownership was confirmed for", () => {
    expect(askedStory(null, asking)).toBeUndefined();
    expect(askedStory({ storyId: STORY, viewer: "account-a" }, asking)).toBeUndefined();
    expect(askedStory({ storyId: STORY, viewer: "account-b" }, asking)).toBe(STORY);
  });

  it("stops asking when the story, the account or the page's eligibility changes", () => {
    const confirmed = { storyId: STORY, viewer: "account-b" };
    expect(askedStory(confirmed, { ...asking, storyId: "019b1234-5678-7abc-8def-0123456789ac" })).toBeUndefined();
    expect(askedStory(confirmed, { ...asking, viewer: null })).toBeUndefined();
    expect(askedStory(confirmed, { ...asking, eligible: false })).toBeUndefined();
  });
});
