// The end of a finished book (R4): the next title in the same world first, tonight's titles and Your books always, and the one
// question an owner is asked. The saver's order, failure and retry are checked as plain functions.
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ANSWER_NOTE, answerNoteFor, answerSaver, askedStory, BoundEdition, EditionShare, keepOwnership, sendOutcome, type AnswerStatus, type MilestoneSend, type Ownership, type ReadingAnswer } from "@/app/t/[slug]/read/Reader";
import type { ShareState } from "@/app/t/[slug]/read/actions";
import { CopySampleLink } from "@/app/t/[slug]/CopySampleLink";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import type { After, ReadTitle } from "@/lib/read-title";
import { canDrawEditionCard } from "@/lib/drawable";
import type { StoryView } from "@/lib/story";
import { editionAudience } from "@/src/publishing/messages";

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
const view: StoryView = {
  target: 1,
  chapters: [{ number: 1, title: "One", last: true, paragraphs: [], complete: true, choices: [], chosen: null }],
  ending: null,
  people: {},
};

function endScreen(props: { after?: After; askAnother?: string; samples?: boolean; view?: StoryView; title?: ReadTitle; worldName?: string | null; number?: number; endedOn?: string; onNewEdition?: () => void } = {}) {
  return renderToStaticMarkup(
    createElement(BoundEdition, {
      title: props.title ?? TITLE,
      samples: props.samples ?? false,
      samplePaths: {},
      view: props.view ?? view,
      ending: { tone: "hopeful", line: "It came right.", epilogue: [] },
      name: "Reader",
      look: PUBLISHED_KITS.holmes,
      frontispiece: null,
      end: "The end.",
      headingRef: { current: null },
      after: props.after,
      askAnother: props.askAnother,
      number: props.number,
      endedOn: props.endedOn,
      worldName: props.worldName,
      onNewEdition: props.onNewEdition,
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
  it("puts the reader's new edition first, then the next title, the question, and the quiet ways on", () => {
    const first = {
      ...view.chapters[0],
      choices: [
        { id: "kept", label: "Keep the letter" },
        { id: "left", label: "Follow Tench to the docks" },
      ],
      chosen: { id: "kept", told: "She kept the letter." },
    };
    const finished = { ...view, chapters: [first] };
    const html = endScreen({ after: { next: NEXT, yours: null }, askAnother: STORY, view: finished, worldName: "Sherlock Holmes’s London", number: 413, endedOn: "2026-12-21", onNewEdition: () => {} });
    expect(html).toContain("A road not taken: “Follow Tench to the docks”.");
    expect(html).toContain("She kept the letter.");
    expect(html.indexOf("A road not taken:")).toBeLessThan(html.indexOf("Begin a new edition of The Fog Ledger"));
    expect(html.indexOf("Begin a new edition of The Fog Ledger")).toBeGreaterThan(-1);
    expect(html.indexOf("Begin a new edition of The Fog Ledger")).toBeLessThan(html.indexOf("Read next:"));
    expect(html).toContain(`href="/t/${TITLE.slug}/cover.png?edition=${STORY}&amp;number=413&amp;finished=2026-12-21"`);
    expect(html).toContain(`download="${TITLE.slug}-edition-card.png"`);
    expect(html.indexOf("Save your edition card")).toBeLessThan(html.indexOf("Read next:"));
    expect(html).toContain(`href="/t/${NEXT.slug}"`);
    expect(html).toContain("Read next: The Lamplighter’s Ledger");
    expect(html.indexOf("Read next:")).toBeLessThan(html.indexOf("Would you read another?"));
    expect(html.indexOf("Would you read another?")).toBeLessThan(html.indexOf("Browse tonight’s titles"));
    expect(html).toContain('href="/books"');
    expect(html).not.toContain(`href="/t/${TITLE.slug}"`);

    const reader = readFileSync(path.join(import.meta.dirname, "..", "app", "t", "[slug]", "read", "Reader.tsx"), "utf8");
    const ending = reader.indexOf("export function BoundEdition");
    const actions = reader.indexOf("<div className={styles.endingActions}>", ending);
    const primary = reader.indexOf("Begin a new edition of {t.title}", actions);
    const share = reader.indexOf("{askAnother ? <ShareEdition storyId={askAnother} /> : null}", actions);
    const onward = reader.indexOf("<Onward after={after}", actions);
    expect(primary).toBeLessThan(share);
    expect(share).toBeLessThan(onward);
  });

  it("names a cover link by the words the cover shows, not by a replacement label", () => {
    const html = endScreen({ samples: true });
    expect(html).toContain('href="/samples/');
    expect(html).not.toContain("Read the back cover.");
  });

  it("offers tonight's titles and Your books when no other title is in the world", () => {
    const html = endScreen({ after: { next: null, yours: null } });
    expect(html).not.toContain("Read next:");
    expect(html).toContain("Browse tonight’s titles");
    expect(html).toContain("Your books, where this one now stands finished");
  });

  it("keeps ending actions usable without a decorative delay", () => {
    const css = readFileSync(path.join(import.meta.dirname, "..", "app", "t", "[slug]", "read", "read.module.css"), "utf8");
    const onward = css.match(/\.onward\s*\{([^}]*)\}/)?.[1] ?? "";

    expect(onward).not.toMatch(/animation|opacity|pointer-events\s*:\s*none/);
    expect(css).not.toContain("@keyframes onward-open");
    expect(css).not.toContain(".onward.revealed");
  });
});

describe("ending-answer announcements", () => {
  it("announces feedback in the Reader's one status and ignores another edition's answer", () => {
    expect(answerNoteFor({ storyId: STORY, status: "saving" }, STORY)).toBe(ANSWER_NOTE.saving);
    expect(answerNoteFor({ storyId: STORY, status: "saved" }, "another-story")).toBeNull();
    expect(answerNoteFor(null, STORY)).toBeNull();

    const reader = readFileSync(path.join(import.meta.dirname, "..", "app", "t", "[slug]", "read", "Reader.tsx"), "utf8");
    const status = reader.lastIndexOf('<p className="visually-hidden" role="status">');
    const poll = reader.indexOf("readIssue === storyId", status);
    const closed = reader.indexOf("closedStory === storyId", status);
    const answer = reader.indexOf("answerNoteFor(answerStatus, storyId)", status);
    expect(status).toBeGreaterThan(-1);
    expect(reader).toContain("onAnswerStatusChange={announceAnswerStatus}");
    expect(reader).toContain("onAnswerStatusChange={onAnswerStatusChange}");
    expect(reader).toContain("onStatusChange={onAnswerStatusChange}");
    expect(reader).toContain("onStatusChange?.(storyId, next)");
    expect(poll).toBeGreaterThan(status);
    expect(poll).toBeLessThan(answer);
    expect(closed).toBeGreaterThan(status);
    expect(closed).toBeLessThan(answer);

    const html = endScreen({ askAnother: STORY });
    expect(html).not.toContain('role="status"');
    expect(html).toContain("Would you read another?");
  });
});

describe("the bound edition number", () => {
  it("omits an unknown number and prints a known one", () => {
    expect(endScreen()).toContain("ifstori</p>");
    expect(endScreen()).not.toContain("0412");
    expect(endScreen({ number: 413 })).toContain("ifstori · No. 0413");
  });
});

describe("the edition card link", () => {
  it("only appears when the title and world can be drawn", () => {
    const edition = { askAnother: STORY, worldName: "Sherlock Holmes’s London", number: 413, endedOn: "2026-12-21" };
    expect(canDrawEditionCard(TITLE.title, edition.worldName, TITLE.genre)).toBe(true);
    expect(endScreen(edition)).toContain("Save your edition card");
    expect(canDrawEditionCard("東京の夜", edition.worldName, TITLE.genre)).toBe(false);
    expect(endScreen({ ...edition, title: { ...TITLE, title: "東京の夜" } })).not.toContain("Save your edition card");
    expect(endScreen({ ...edition, worldName: "東京" })).not.toContain("Save your edition card");
  });
});

describe("would you read another?", () => {
  it("is asked of an owner before the quiet ways on, with Yes, Maybe and No unpressed", () => {
    const html = endScreen({ after: { next: null, yours: null }, askAnother: STORY });
    expect(html.indexOf("Would you read another?")).toBeLessThan(html.indexOf("Your books, where this one now stands finished"));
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
    expect(statuses).toEqual(["saving", "saved", "saving", "unconfirmed", "saving", "saved"]);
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
    expect(statuses).toEqual(["saving", "unconfirmed"]);
    await answers.choose("maybe");
    expect(sent).toEqual(["maybe", "maybe"]);
    expect(statuses).toEqual(["saving", "unconfirmed", "saving", "saved"]);
  });

  it("sends a correction of a kept answer as a request of its own", async () => {
    const { answers, sent, statuses } = recordingSaver();
    await answers.choose("yes");
    await answers.choose("no");
    expect(sent).toEqual(["yes", "no"]);
    expect(statuses.at(-1)).toBe("saved");
  });

  it("counts only a 2xx as stored, and a refusal or a server failure as not stored", () => {
    expect([200, 204, 299].map((status) => sendOutcome(status))).toEqual(["ok", "ok", "ok"]);
    expect([400, 403, 404, 409].map((status) => sendOutcome(status))).toEqual(["rejected", "rejected", "rejected", "rejected"]);
    expect([500, 503].map((status) => sendOutcome(status))).toEqual(["unknown", "unknown"]);
  });

  it("never reports a storage failure as saved", async () => {
    const { answers, statuses } = recordingSaver(["unknown"]);
    await answers.choose("yes");
    expect(statuses).toEqual(["saving", "unconfirmed"]);
    expect(statuses).not.toContain("saved");
  });

  it("sends a refused answer again when the same answer is chosen again", async () => {
    const { answers, sent, statuses } = recordingSaver(["rejected", "ok"]);
    await answers.choose("maybe");
    expect(statuses).toEqual(["saving", "failed"]);
    await answers.choose("maybe");
    expect(sent).toEqual(["maybe", "maybe"]);
    expect(statuses.at(-1)).toBe("saved");
  });
});

const STORY_B = "019b1234-5678-7abc-8def-0123456789ac";

describe("the question names only a story the server confirms for the same inputs", () => {
  const now = { storyId: STORY, viewer: "account-b", eligible: true };
  const confirmed: Ownership = { storyId: STORY, viewer: "account-b", eligible: true };

  it.each([
    ["the server confirmed this account for this story, and the page is eligible", confirmed, now, STORY],
    ["nothing is confirmed yet, or the check failed", null, now, undefined],
    ["the confirmation is for another account (an edition of A, with B signed in)", { ...confirmed, viewer: "account-a" }, now, undefined],
    ["the confirmation is for another story", { ...confirmed, storyId: STORY_B }, now, undefined],
    ["no account is signed in", confirmed, { ...now, viewer: null }, undefined],
    ["the page is not eligible (a sample, a copy, a reread, or not finished)", confirmed, { ...now, eligible: false }, undefined],
    ["the edition holds no story", confirmed, { ...now, storyId: undefined }, undefined],
  ])("%s", (_name, owned, inputs, expected) => {
    expect(askedStory(owned, inputs)).toBe(expected);
  });

  it("does not bring a confirmation back when the page changes back while the new check is pending", () => {
    const dropped = keepOwnership(confirmed, { ...now, eligible: false });
    expect(askedStory(dropped, now)).toBeUndefined();
    const pending = keepOwnership(dropped, now);
    expect(askedStory(pending, now)).toBeUndefined();
  });
});

describe("the page hands the question only what that check allows", () => {
  // Book's live path cannot render without a browser, so the two lines that wire it are pinned in its source.
  const reader = readFileSync(path.join(import.meta.dirname, "..", "app", "t", "[slug]", "read", "Reader.tsx"), "utf8");

  it("passes askedStory's answer to the question, and drops a confirmation during the render whose inputs it no longer matches", () => {
    expect(reader).toContain("askAnother={askedStory(owned, { storyId, viewer: sessionUser, eligible: eligibleToAsk })}");
    expect(reader).toContain("const stillConfirmed = keepOwnership(owned, { storyId, viewer: sessionUser, eligible: eligibleToAsk });");
    expect(reader).toContain("if (stillConfirmed !== owned) setOwned(stillConfirmed);");
  });
});

const PUBLIC_ID = "Xq7Rk2mVd9cLw4Ht8Ns3Ab";
const audience = (state: Partial<ShareState> = {}): ShareState => ({ publicId: null, visibility: "public", worldOpen: true, takenDown: false, webReaders: false, ...state });

describe("the owner's share line at the ending", () => {
  const states: [string, Partial<ShareState>, string][] = [
    ["only the owner, while it is private", { visibility: "private" }, "Only you can open it."],
    ["signed-in readers with the link", { visibility: "unlisted" }, "Signed-in readers with the link can open it. It is listed nowhere."],
    ["any signed-in reader, while it is public", { visibility: "public" }, "Any signed-in reader can open it. It is listed under the stories set in its world."],
    ["anyone with the link, once signed-out readers are allowed", { webReaders: true }, "Anyone with the link can read it, signed in or not. You have allowed this."],
    ["the owner only, once taken down", { takenDown: true }, "It has been taken down, so only you can open it."],
    ["the owner only, while its world is private", { worldOpen: false }, "Its world is private, so this stays yours."],
  ];

  it.each(states)("says who can open it for %s", (_name, state, text) => {
    expect(editionAudience(audience(state))).toBe(text);
  });

  it("says anyone only where signed-out readers are allowed", () => {
    for (const visibility of ["private", "unlisted", "public"] as const) {
      for (const worldOpen of [true, false]) {
        for (const takenDown of [true, false]) expect(editionAudience(audience({ visibility, worldOpen, takenDown }))).not.toMatch(/anyone/i);
      }
    }
    expect(editionAudience(audience({ webReaders: true }))).toMatch(/^Anyone with the link/);
  });

  it("names a shared edition by its public address, and never by its story id", () => {
    const html = renderToStaticMarkup(createElement(EditionShare, { storyId: STORY, state: audience({ publicId: PUBLIC_ID }) }));
    expect(html).toContain("Review who can read this edition");
    expect(html).toContain(`href="/e/${PUBLIC_ID}"`);
    expect(html).not.toContain(STORY);
  });

  it("names the owner's own edition by its story id only until it has a public address", () => {
    expect(renderToStaticMarkup(createElement(EditionShare, { storyId: STORY, state: audience() }))).toContain(`href="/e/${STORY}"`);
  });

  it("offers a title's sample under its own label, and keeps the back cover's label", () => {
    const url = "https://ifstori.example/t/the-fog-ledger-1a2b3c4d";
    expect(renderToStaticMarkup(createElement(CopySampleLink, { url, title: TITLE.title, label: "Share a sample instead" }))).toContain("Share a sample instead");
    expect(renderToStaticMarkup(createElement(CopySampleLink, { url, title: TITLE.title }))).toContain("Copy sample link");
  });

  it("keeps the sample and question after the next-read action and before the quiet ways on", () => {
    const reader = readFileSync(path.join(import.meta.dirname, "..", "app", "t", "[slug]", "read", "Reader.tsx"), "utf8");
    const html = endScreen({ after: { next: NEXT, yours: null }, askAnother: STORY });
    const nextRead = html.indexOf("Read next:");
    const question = html.indexOf("Would you read another?");
    expect(nextRead).toBeGreaterThan(-1);
    expect(nextRead).toBeLessThan(question);
    expect(question).toBeLessThan(html.indexOf("Browse tonight’s titles"));

    const onward = reader.indexOf("function Onward");
    const sample = reader.indexOf("<ShareSample slug={slug} title={title} />", onward);
    const another = reader.indexOf("{askAnother ? <Another", sample);
    expect(sample).toBeGreaterThan(onward);
    expect(another).toBeGreaterThan(sample);
    expect(another).toBeLessThan(reader.indexOf("<p className={styles.ways}>", another));
  });
});

describe("the uncertain failure's words", () => {
  it("say the answer may not have been kept, and that it can be chosen once more", () => {
    expect(ANSWER_NOTE.unconfirmed).toBe("We couldn't confirm your answer. Choose it again to try once more.");
  });
});
