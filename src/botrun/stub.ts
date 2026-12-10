// The stand-in for the engine in a dry run: a story that is "written" on a timeline, with costs reserved against the run's
// budget as real calls are, and no model, database or network behind it. It proves the harness (pacing, the cap, the
// report) without a paid call. Its timings are inputs, not measurements.
import { admitUsd } from "@/src/llm/meter";
import { LENGTH_CHAPTERS, type Length } from "@/src/story/terms";
import type { BotBudget } from "./spend";
import { isCustomCast } from "@/src/story/cast-policy";
import type { ActPlanned, ActPlanRun, BeginSpec, Begun, Clock, Failure, ReaderEngine, StoryAudit, StoryShot } from "./types";

export interface StubOptions {
  clock: Clock;
  /** Calls are reserved against it and counted, as real ones are; none means no cap. */
  budget?: BotBudget | null;
  /** The chapters of a story of each length; the plan's own target by default. */
  chapters?: Partial<Record<Length, number>>;
  /** The acts of a story of each length. */
  acts?: Partial<Record<Length, number>>;
  words?: number;
  /** From a chapter's row to its first paragraph, and to its last. */
  firstParagraphMs?: number;
  writeMs?: number;
  /** From a chapter's last paragraph to its choices. */
  offerMs?: number;
  /** How long the showrunner takes over an act, started when the reader picks the choice into the act's last chapter. */
  actPlanMs?: number;
  planMs?: number;
  usd?: { plan?: number; chapter?: number; actPlan?: number };
  /** Chapters held once by the release gate: the reader sees a failure until Retry. */
  holds?: number[];
  /** Acts the part planner plans because the showrunner agent did not hand one in. */
  fallbackActs?: number[];
}

const DEFAULTS = { words: 900, firstParagraphMs: 6_000, writeMs: 30_000, offerMs: 4_000, actPlanMs: 20_000, planMs: 90_000 };
const TONES = ["hopeful", "bittersweet", "dark"];
const ACTS: Record<Length, number> = { short: 1, medium: 3, novel: 5 };

interface Chapter {
  number: number;
  rowAt: number;
  firstAt: number;
  completeAt: number;
  choicesAt: number;
  /** The last chapter of an act of a story planned act by act: its choices wait for the act's plan, which lands at this time. */
  planAt: number | null;
  held: boolean;
  /** The release gate has had its say on this chapter (held it, once, if the options say so). */
  gated: boolean;
  paragraphs: string[];
}

interface Call {
  stage: string;
  usd: number;
  ms: number;
}

interface Story {
  total: number;
  acts: number;
  /** Planned act by act, as an ask with settings of its own is (wantsShowrunner); else the whole story is planned at the ask and no act waits on a plan. */
  byAct: boolean;
  planned: ActPlanned[];
  chapters: Chapter[];
  calls: Call[];
  holds: number;
  retried: number;
  tone: string;
}

const words = (n: number) => Array.from({ length: n }, (_, i) => ["lamp", "stair", "letter", "rain", "door", "ledger", "quiet", "window"][i % 8]);
const paragraphsOf = (count: number) => {
  const per = Math.ceil(count / 6);
  return Array.from({ length: 6 }, (_, i) => words(per).join(" ") + `. (${i + 1})`);
};

export class StubEngine implements ReaderEngine {
  private stories = new Map<string, Story>();
  private opts: StubOptions & typeof DEFAULTS;
  /** Every choice made, with the time it was made: for a test to read what the bots did. */
  readonly choices: { storyId: string; at: number; action: string }[] = [];

  constructor(options: StubOptions) {
    this.opts = { ...DEFAULTS, ...options };
  }

  private get clock(): Clock {
    return this.opts.clock;
  }

  private usd(kind: "plan" | "chapter" | "actPlan") {
    return { plan: 0.05, chapter: 0.03, actPlan: 0.06, ...this.opts.usd }[kind];
  }

  /** Reserves a call's cost against the run's budget (throwing BuildHalt when it would pass the cap), then counts it, as the real calls do. */
  private async spend(story: Story, stage: string, usd: number, ms: number) {
    const admission = await admitUsd(this.opts.budget ?? undefined, usd);
    try {
      admission.settle(usd);
      story.calls.push({ stage, usd, ms });
    } finally {
      admission.release();
    }
  }

  private partOf(story: Story, number: number) {
    return Math.ceil((number * story.acts) / story.total);
  }

  private chapterAt(number: number, rowAt: number): Chapter {
    const firstAt = rowAt + this.opts.firstParagraphMs;
    const completeAt = rowAt + this.opts.writeMs;
    return { number, rowAt, firstAt, completeAt, choicesAt: completeAt + this.opts.offerMs, planAt: null, held: false, gated: false, paragraphs: paragraphsOf(this.opts.words) };
  }

  async begin(spec: BeginSpec): Promise<Begun> {
    const planMs = spec.start === "ask" ? this.opts.planMs : null;
    const storyId = `stub-${spec.index}-${spec.seed}`;
    const story: Story = {
      total: this.opts.chapters?.[spec.length] ?? LENGTH_CHAPTERS[spec.length].target,
      acts: this.opts.acts?.[spec.length] ?? ACTS[spec.length],
      byAct: spec.length !== "short" && spec.start === "ask" && isCustomCast({ cast: { default: spec.cast, presence: {} }, seat: spec.seat }),
      planned: [],
      chapters: [],
      calls: [],
      holds: 0,
      retried: 0,
      tone: TONES[(spec.index + spec.seed) % TONES.length],
    };
    if (spec.start === "ask") {
      await this.spend(story, "story-plan", this.usd("plan"), planMs!);
      await this.clock.sleep(planMs!);
    }
    if (story.byAct) story.planned.push({ act: 1, by: "showrunner", outcome: "submitted", costUsd: null, secondsToPlan: null, secondsToOpen: null });
    const beganAt = this.clock.now();
    await this.spend(story, "story-chapter", this.usd("chapter"), this.opts.writeMs);
    // A title's first chapter is written before anyone opens it.
    story.chapters.push({ number: 1, rowAt: beganAt, firstAt: beganAt + 800, completeAt: beganAt + 800, choicesAt: beganAt + 800 + this.opts.offerMs, planAt: null, held: false, gated: false, paragraphs: paragraphsOf(this.opts.words) });
    this.stories.set(storyId, story);
    return { storyId, title: `Stub story ${spec.index + 1}`, planMs, beganAt };
  }

  async read(storyId: string): Promise<StoryShot | null> {
    const story = this.stories.get(storyId);
    if (!story) return null;
    const now = this.clock.now();
    let failed = false;
    const chapters = story.chapters
      .filter((c) => c.rowAt <= now)
      .map((c) => {
        if (this.opts.holds?.includes(c.number) && !c.gated && c.completeAt <= now) {
          [c.gated, c.held] = [true, true];
          story.holds++;
        }
        if (c.held) failed = true;
        const complete = !c.held && c.completeAt <= now;
        const shown = c.held || c.firstAt > now ? [] : complete ? c.paragraphs : c.paragraphs.slice(0, 3);
        const last = c.number === story.total;
        return {
          number: c.number,
          title: `Chapter ${c.number}`,
          paragraphs: shown,
          complete,
          choices: complete && !last && c.choicesAt <= now && (c.planAt === null || c.planAt <= now) ? [{ id: `${c.number}-a`, label: "Go on alone" }, { id: `${c.number}-b`, label: "Ask for help" }] : [],
          ...(story.acts > 1 ? { part: this.partOf(story, c.number) } : {}),
        };
      });
    const final = chapters.find((c) => c.number === story.total);
    const newest = story.chapters.at(-1)!;
    // The interlude: the next chapter is not in the book yet, or the act's plan is late and the last chapter of the act has no choices.
    const waitingForPlan = story.chapters.some((c) => c.planAt !== null && !c.held && c.completeAt + this.opts.offerMs <= now && now < c.planAt);
    return { chapters, ending: final?.complete ? { tone: story.tone } : null, failed, pending: newest.rowAt > now || waitingForPlan };
  }

  async choose(storyId: string, action: string): Promise<boolean> {
    const story = this.stories.get(storyId);
    const now = this.clock.now();
    const current = story?.chapters.at(-1);
    if (!story || !current || current.choicesAt > now || current.held) return false;
    const next = current.number + 1;
    if (next > story.total) return false;
    this.choices.push({ storyId, at: now, action });
    await this.spend(story, "story-chapter", this.usd("chapter"), this.opts.writeMs);
    // The choice into an act's last chapter sets the showrunner to plan the act that follows; that chapter's own choices wait for the plan.
    let planAt: number | null = null;
    if (story.byAct && next < story.total && this.partOf(story, next + 1) > this.partOf(story, next)) {
      const act = this.partOf(story, next + 1);
      const by = this.opts.fallbackActs?.includes(act) ? "planner" : "showrunner";
      await this.spend(story, "agent-showrunner", this.usd("actPlan"), this.opts.actPlanMs);
      story.planned.push({ act, by, outcome: by === "planner" ? "planner (agent: stub)" : "submitted", costUsd: this.usd("actPlan"), secondsToPlan: this.opts.actPlanMs / 1000, secondsToOpen: null });
      planAt = now + this.opts.actPlanMs;
    }
    // Written ahead from the moment the choices were offered, which for the chapter after an act's plan is when the plan landed.
    const rowAt = current.planAt === null ? current.choicesAt : Math.max(current.choicesAt, current.planAt);
    story.chapters.push({ ...this.chapterAt(next, rowAt), planAt });
    return true;
  }

  async retry(storyId: string): Promise<boolean> {
    const story = this.stories.get(storyId);
    const held = story?.chapters.find((c) => c.held);
    if (!story || !held) return false;
    const now = this.clock.now();
    story.retried++;
    await this.spend(story, "story-chapter", this.usd("chapter"), this.opts.writeMs);
    Object.assign(held, { held: false, rowAt: now, firstAt: now + this.opts.firstParagraphMs, completeAt: now + this.opts.writeMs, choicesAt: now + this.opts.writeMs + this.opts.offerMs });
    return true;
  }

  async settle(): Promise<void> {}

  async audit(storyId: string): Promise<StoryAudit> {
    const story = this.stories.get(storyId);
    if (!story) throw new Error("no such story");
    const costByStage: Record<string, number> = {};
    for (const c of story.calls) costByStage[c.stage] = (costByStage[c.stage] ?? 0) + c.usd;
    const actPlans: ActPlanRun[] = story.calls.filter((c) => c.stage === "agent-showrunner").map((c) => ({ costUsd: c.usd, openingUsd: 0, ms: c.ms, callIds: [] }));
    const failures: Failure[] = Array.from({ length: story.holds }, (_, i) => ({ kind: "hold", storyId, detail: `stub chapter held (${i + 1})`, callIds: [`stub-call-${i + 1}`] }));
    return {
      costUsd: story.calls.reduce((n, c) => n + c.usd, 0),
      calls: story.calls.length,
      costByStage,
      retries: 0,
      failedCalls: 0,
      holds: story.holds,
      outputRepairs: 0,
      contradictionRepairs: 0,
      contradictionsLeft: 0,
      actPlans,
      initialPlanUsd: story.calls.some((c) => c.stage === "story-plan") ? story.calls.filter((c) => c.stage === "story-plan").reduce((n, c) => n + c.usd, 0) : null,
      actPath: { byAct: story.byAct, acts: story.planned, agent: story.planned.filter((a) => a.by === "showrunner").length, fallback: story.planned.filter((a) => a.by === "planner").length },
      newPeople: null,
      failures,
    };
  }
}
