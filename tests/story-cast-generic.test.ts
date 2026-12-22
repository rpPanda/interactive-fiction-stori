import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROMANCE_SETTINGS, ROMANCE_SHORT, romanceCasting, romanceWorld } from "@/fixtures/stories/romance";
import type { Db } from "@/src/db";
import { getPack } from "@/src/packs";
import { DEFAULT_CAST } from "@/src/story/cast-policy";
import { planStory } from "@/src/story/planner";
import { leakPromptsFor } from "@/src/story/leaks";
import { genericPrompts, plannedFrom } from "@/src/story/planner-generic";
import type { Brief } from "@/src/story/brief";

// The generic planner (a genre that is not the mystery) is held to the reader's cast and seat as the mystery's is.
const model = vi.hoisted(() => ({ calls: [] as { id: string; version: number; text: string }[], answers: [] as unknown[] }));
vi.mock("@/src/llm/call", async (original) => ({
  ...(await original<typeof import("@/src/llm/call")>()),
  callStructured: vi.fn(async (_ctx: unknown, prompt: { id: string; version: number; render: (i: never) => string }, input: never) => {
    model.calls.push({ id: prompt.id, version: prompt.version, text: prompt.render(input) });
    if (prompt.id.startsWith("story.plan.leaks")) {
      const given = input as { briefs: Brief[] };
      const output = { briefs: given.briefs.map((_, index) => ({ index, reasoning: "fine", leaks: false, quote: "" })), sheets: { reasoning: "fine", leaks: false, quote: "" } };
      return { ok: true, output, callId: "c", costUsd: null, attemptIds: ["leak"] };
    }
    const output = model.answers.shift();
    return output ? { ok: true, output, callId: "c", costUsd: null, attemptIds: [`${prompt.id}#${model.calls.length}`] } : { ok: false, error: "no answer", callId: "c", attemptIds: [] };
  }),
}));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => ({}) }));

const pack = getPack("genre", "romance")!;
const casting = { ...romanceCasting(), candidates: romanceCasting().candidates.map((c) => ({ ...c, id: c.name })) };
const answer = (swap?: [string, string]) => {
  const text = JSON.stringify({ reasoning: "Harriet and Ashby.", plan: plannedFrom(pack, ROMANCE_SHORT) });
  return JSON.parse(swap ? text.split(swap[0]).join(swap[1]) : text);
};
const planned = (settings = ROMANCE_SETTINGS, extra: object = {}) => planStory({} as Db, { world: romanceWorld(), casting, settings, recent: [], genre: "romance", ...extra }, "unit/cast-generic");

beforeEach(() => {
  model.calls = [];
  model.answers = [];
});

type Form = { plan: { cast: object[]; acts: { present: string[]; turns: { event: string }[] }[]; actions: { after: number; effects: { standings: object[] } }[] } };
/** The fixture's plan with Captain Denny cast from the world and on stage in the first three chapters. */
const withDenny = (form: Form) => {
  form.plan.cast.push({ key: "denny", name: "Captain Denny", part: "An officer of the militia", sheet: "A lively officer and a great dancer, who talks the whole length of a walk. He says, 'I never sit out a set.'", worldName: "Captain Denny", age: "adult", role: null });
  for (const act of form.plan.acts.slice(0, 3)) act.present.push("denny");
  return form;
};

describe("the featured people the reader invested in, on every route of a plan of another genre", () => {
  it("sends back a plan in which a featured person the reader sided with is killed on a route, and accepts the plan without it", async () => {
    const settings = { ...ROMANCE_SETTINGS, cast: { default: "leads-present" as const, presence: { "Captain Denny": "featured" as const } } };
    const form = withDenny(answer());
    form.plan.actions.find((a) => a.after === 1)!.effects.standings.push({ from: "protagonist", toward: "denny", axis: "trust", word: "trusts" });
    form.plan.acts[1].turns[0].event = "Captain Denny is found dead in the lane behind the assembly rooms.";
    model.answers = [form, withDenny(answer())];
    const result = await planned(settings);
    expect(model.calls.slice(0, 2).map((c) => c.id)).toEqual(["story.plan.romance", "story.plan.romance.repair"]);
    expect(model.calls.slice(2)).not.toHaveLength(0);
    expect(model.calls.slice(2).every((c) => c.id === "story.plan.leaks.romance.long")).toBe(true);
    expect(model.calls[1].text).toMatch(/Captain Denny.*featured at the reader's wish.*sided with.*killed in chapter 2 without the plan's say/);
    expect(result.ok).toBe(true);
  });
});

describe("the briefs of a plan of another genre, read for the people kept out", () => {
  it("sends back a plan whose brief names someone the reader kept out, wherever in the plan the name came from", async () => {
    const settings = { ...ROMANCE_SETTINGS, cast: { default: "leads-present" as const, presence: { "Georgiana Darcy": "absent" as const } } };
    const form = answer() as { plan: { acts: { place: string }[] } };
    form.plan.acts[0].place = "darcy";
    model.answers = [form, answer()];
    const result = await planned(settings);
    expect(model.calls[1].id).toBe("story.plan.romance.repair");
    expect(model.calls[1].text).toContain(`"Georgiana Darcy", who is absent from this book at the reader's wish, is named in the brief for chapter 1`);
    expect(result.ok).toBe(true);
  });
});

describe("the problems a planner is sent back", () => {
  it("never say a name the book has not used by the seat, the full name or the surname, and say where it was used", async () => {
    const hidden = { ...casting, later: ["Mr. Ambrose Quillfeather"] };
    const form = answer() as { plan: { acts: { turns: { event: string }[] }[] } };
    form.plan.acts[0].turns[0].event = "Quillfeather calls on the Lodge at noon.";
    model.answers = [form, answer()];
    const result = await planned(ROMANCE_SETTINGS, { casting: hidden });
    expect(model.calls[1].id).toBe("story.plan.romance.repair");
    const problems = model.calls[1].text.slice(model.calls[1].text.indexOf("<problems>"), model.calls[1].text.indexOf("</problems>"));
    expect(problems).toMatch(/a name the book has not used by this point in the story.*is named in chapter 1/);
    expect(problems).not.toMatch(/Quillfeather|Ambrose/);
    // An invented person who takes such a name is told it cannot be used, not that it belongs to a character of the world.
    const taken = answer() as { plan: { cast: { name: string; worldName: string | null }[] } };
    Object.assign(taken.plan.cast[0], { name: "Mr. Ambrose Quillfeather", worldName: null });
    model.calls = [];
    model.answers = [taken, answer()];
    await planned(ROMANCE_SETTINGS, { casting: hidden });
    const other = model.calls[1].text.slice(model.calls[1].text.indexOf("<problems>"), model.calls[1].text.indexOf("</problems>"));
    expect(other).toContain('has a name the story cannot use at this point');
    expect(other).not.toMatch(/character of the world/);
    expect(result.ok).toBe(true);
  });
});

describe("a genre other than the mystery, planned for a reader who chose the cast", () => {
  it("is planned as it always was for the default cast: the prompt's own version, no cast sections", async () => {
    model.answers = [answer()];
    const result = await planned({ ...ROMANCE_SETTINGS, cast: DEFAULT_CAST });
    expect(result.ok).toBe(true);
    expect(model.calls[0]).toMatchObject({ id: "story.plan.romance", version: genericPrompts(pack).plan.version });
    const leakId = `story.plan.leaks.romance${ROMANCE_SHORT.acts.length > 3 ? ".long" : ""}`;
    const leakVersion = leakPromptsFor(pack)[ROMANCE_SHORT.acts.length > 3 ? 1 : 0].version;
    expect(model.calls.slice(1)).not.toHaveLength(0);
    expect(model.calls.slice(1).every((c) => c.id === leakId && c.version === leakVersion)).toBe(true);
    expect(model.calls.some((c) => c.id === "story.plan.romance.repair")).toBe(false);
    expect(model.calls[0].text).not.toMatch(/cast_choices|entry_point|chosen_cast/);
  });

  it("shows the planner the reader's choices, the seat and the casting under a version of its own, and sends back a plan that casts someone kept absent", async () => {
    const entry = { id: "s1", role: "a guest at the assembly", at: "book/1", text: "An invitation arrives.", meets: ["Charlotte Lucas"] };
    const settings = { ...ROMANCE_SETTINGS, seat: "s1", cast: { default: "leads-present" as const, presence: { "Charlotte Lucas": "absent" as const, "Mr. Charles Bingley": "featured" as const } } };
    const chosen = { picks: [{ role: "love-interest", name: "Mr. Charles Bingley", reason: "A good-natured gentleman." }] };
    // The first plan casts Charlotte Lucas in Jane's place; the second is the fixture's own, which has no Charlotte.
    model.answers = [answer(["Jane Bennet", "Charlotte Lucas"]), answer()];
    const result = await planned(settings, { entry, chosen });

    const [first, second] = model.calls;
    expect([first.id, first.version, second.id, second.version]).toEqual(["story.plan.romance", genericPrompts(pack).plan.castVersion("cast+entry+chosen"), "story.plan.romance.repair", genericPrompts(pack).repair.castVersion("cast+entry+chosen")]);
    for (const text of [first.text, second.text]) {
      expect(text).toMatch(/<cast_choices>[\s\S]*Featured[^\n]*Mr\. Charles Bingley[\s\S]*Absent[^\n]*Charlotte Lucas[\s\S]*<\/cast_choices>/);
      expect(text).toContain("<entry_point>");
      expect(text).toContain("<chosen_cast>");
      expect(text).toContain("- love-interest: Mr. Charles Bingley: A good-natured gentleman.");
    }
    expect(second.text).toContain("is absent from this book at the reader's wish");
    // Bingley was asked for and neither plan casts him: the featured rule reached the generic check too, so the plan is refused.
    expect(second.text).toMatch(/Mr\. Charles Bingley.*featured/);
    expect(result.ok).toBe(false);
  });
});
