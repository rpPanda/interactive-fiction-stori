// One bot reading one story the way the reading page's reader does: begin it, read each chapter for the time a reader
// takes, choose, and go on to the ending. It polls the story as the page does, so the writing the page would start gets
// started, and it times what a reader would feel: the wait for the first paragraph, the wait at the end of a chapter for
// the choices, and the interlude when the next chapter is not yet in the book.
import { BuildHalt } from "@/src/llm/budget";
import { safeMessage } from "@/src/llm/redact";
import { botSeed, pick, seeded } from "./choose";
import { readingMs, wordCount } from "./pace";
import type { BeginSpec, ChapterRecord, Clock, Failure, Halt, Pace, ReaderEngine, ShotChapter, StoryAudit, StoryReport, StoryShot } from "./types";

export interface BotDeps {
  engine: ReaderEngine;
  clock: Clock;
  pace: Pace;
  /** How often the story is read while the bot waits (the page reads a live story every 2.5 seconds). */
  pollMs: number;
  /** A story that shows no progress for this long has stalled. */
  stallMs: number;
  /** How many times a bot presses Retry on a chapter that failed before it gives the story up. */
  maxRetries: number;
  /** How long to wait, at the end, for the writing a story left running. */
  settleMs: number;
  /** Choices to make in order (see choose.ts pick), then random. */
  policy: string[];
  /** Why the run is over (the cap would be passed); null while it goes on. */
  halted: () => Halt | null;
}

class Stopped extends Error {
  constructor(
    readonly status: "halted" | "failed",
    message: string,
  ) {
    super(message);
  }
}

const chapterOf = (shot: StoryShot, number: number): ShotChapter | undefined => shot.chapters.find((c) => c.number === number);

/** Reads one story to its end, or as far as the run's cap or a failure lets it go. Never throws: a story that ends badly is a report. */
export async function runBot(spec: BeginSpec, deps: BotDeps): Promise<StoryReport> {
  const { engine, clock, pace } = deps;
  const random = seeded(botSeed(spec.seed, spec.index));
  const started = clock.now();
  const report: StoryReport = {
    index: spec.index,
    storyId: null,
    readerId: spec.readerId,
    length: spec.length,
    genre: spec.genre,
    start: spec.start,
    title: null,
    status: "failed",
    error: null,
    ending: null,
    route: [],
    chapters: [],
    planMs: null,
    firstParagraphMs: null,
    actBreakWaitsMs: [],
    interludes: { count: 0, totalMs: 0 },
    retriesByReader: 0,
    totalMs: 0,
    actPath: null,
    audit: null,
    failures: [],
  };
  const note = (f: Omit<Failure, "storyId">) => report.failures.push({ ...f, storyId: report.storyId ?? "" });

  try {
    const begun = await engine.begin(spec);
    report.storyId = begun.storyId;
    report.title = begun.title;
    report.planMs = begun.planMs;
    const storyId = begun.storyId;
    let retries = 0;

    /** Reads the story until `ready` gives something, handling what the page would: a failed chapter is retried, a stalled story given up. */
    const waitFor = async <T>(number: number, ready: (shot: StoryShot) => T | null): Promise<T> => {
      let seen = "";
      let changed = clock.now();
      for (;;) {
        const halt = deps.halted();
        if (halt) throw new Stopped("halted", halt.message);
        const shot = await engine.read(storyId);
        if (!shot) throw new Stopped("failed", "the story is gone");
        const got = ready(shot);
        if (got !== null) return got;
        if (shot.failed) {
          // The page offers Retry on a failed or held chapter; a bot presses it, a few times.
          note({ kind: "hold", chapter: number, detail: `chapter ${number} failed or was held; the reader sees the failure`, callIds: [] });
          if (retries >= deps.maxRetries || !(await engine.retry(storyId))) throw new Stopped("failed", `chapter ${number} could not be written`);
          retries++;
          report.retriesByReader = retries;
          changed = clock.now();
        }
        const print = shot.chapters.map((c) => `${c.number}:${c.paragraphs.length}${c.complete ? "c" : ""}${c.choices.length}`).join(",") + (shot.pending ? "p" : "");
        if (print !== seen) [seen, changed] = [print, clock.now()];
        else if (clock.now() - changed > deps.stallMs) throw new Stopped("failed", `no progress for ${Math.round(deps.stallMs / 1000)} s at chapter ${number}`);
        await clock.sleep(deps.pollMs);
      }
    };

    let number = 1;
    let since = begun.beganAt;
    let previousPart: number | null = null;
    // What the reader waited at the end of the chapter before for the act's plan (the break's interlude), part of the wait at the act break.
    let breakWaitMs = 0;
    for (;;) {
      // The first whole paragraph; before it, a chapter not yet in the book (after a choice) is the interlude.
      const interlude = { at: null as number | null };
      let interludeMs: number | null = null;
      const first = await waitFor(number, (shot) => {
        const chapter = chapterOf(shot, number);
        if (chapter?.paragraphs.length) return chapter;
        if (number > 1 && (!chapter || shot.pending)) interlude.at ??= since;
        return null;
      });
      const firstAt = clock.now();
      if (interlude.at !== null) {
        interludeMs = firstAt - interlude.at;
        report.interludes.count++;
        report.interludes.totalMs += interludeMs;
        note({ kind: "interlude", chapter: number, detail: `the next chapter was not in the book for ${(interludeMs / 1000).toFixed(1)} s after the choice`, callIds: [] });
      }
      const firstParagraphMs = firstAt - since;
      if (number === 1) report.firstParagraphMs = firstParagraphMs;

      // A reader reads as the paragraphs come, but cannot finish before the chapter is written.
      const whole = await waitFor(number, (shot) => {
        const chapter = chapterOf(shot, number);
        return chapter?.complete ? { chapter, ending: shot.ending } : null;
      });
      const words = wordCount(whole.chapter.paragraphs);
      const readMs = readingMs(words, pace);
      const done = firstAt + readMs;
      if (done > clock.now()) await clock.sleep(done - clock.now());

      const part = whole.chapter.part ?? null;
      const opensPart = number > 1 && part !== null && part !== previousPart;
      previousPart = part ?? previousPart;
      const record: ChapterRecord = { number, title: first.title, words, firstParagraphMs, readMs, endWaitMs: 0, interludeMs, endInterludeMs: null, part, opensPart };
      report.chapters.push(record);
      // The wait at an act break is what the reader waited for the plan at the end of the chapter before, and from the choice to the opening's first paragraph (an interlude after the choice is part of that).
      if (opensPart) report.actBreakWaitsMs.push(breakWaitMs + firstParagraphMs);
      breakWaitMs = 0;

      if (whole.ending) {
        report.ending = whole.ending.tone;
        report.status = "ended";
        break;
      }
      // The choices after the last chapter of an act are offered once the act is planned: until then the page shows the interlude (shot.pending).
      const ending = { at: null as number | null };
      const offered = await waitFor(number, (shot) => {
        const chapter = chapterOf(shot, number);
        if (chapter?.choices.length) return chapter.choices;
        if (shot.pending) ending.at ??= done;
        return null;
      });
      record.endWaitMs = Math.max(0, clock.now() - done);
      if (ending.at !== null) {
        record.endInterludeMs = clock.now() - ending.at;
        breakWaitMs = record.endInterludeMs;
        report.interludes.count++;
        report.interludes.totalMs += record.endInterludeMs;
        note({ kind: "interlude", chapter: number, detail: `the choices after chapter ${number}, the last of an act, waited ${(record.endInterludeMs / 1000).toFixed(1)} s for the act's plan`, callIds: [] });
      }

      const choice = pick(offered, deps.policy[number - 1], random);
      since = clock.now();
      if (!(await engine.choose(storyId, choice.id))) throw new Stopped("failed", `the choice "${choice.id}" after chapter ${number} was refused`);
      report.route.push(choice.id);
      number++;
    }
  } catch (e) {
    if (e instanceof Stopped) [report.status, report.error] = [e.status, e.message];
    else if (e instanceof BuildHalt) [report.status, report.error] = ["halted", e.message];
    else [report.status, report.error] = [deps.halted() ? "halted" : "failed", safeMessage(e)];
    if (report.status === "failed") note({ kind: "failed", detail: report.error ?? "failed", callIds: [] });
  }

  report.totalMs = clock.now() - started;
  if (report.storyId) {
    // What a reader who left would leave running (memory, the world's chronicle) belongs to the story's cost.
    await engine.settle(report.storyId, deps.settleMs).catch(() => undefined);
    report.audit = await engine.audit(report.storyId, spec).catch((e: unknown): StoryAudit | null => {
      note({ kind: "check", detail: `the audit of the story's calls failed: ${safeMessage(e)}`, callIds: [] });
      return null;
    });
    report.actPath = report.audit?.actPath ?? null;
    if (report.audit) {
      // An interlude is traced to the act plans the story had run: the calls that were late.
      const plans = report.audit.actPlans.flatMap((a) => a.callIds).slice(0, 4);
      for (const f of report.failures) if (f.kind === "interlude") f.callIds = plans;
      report.failures.push(...report.audit.failures);
    }
  }
  return report;
}
