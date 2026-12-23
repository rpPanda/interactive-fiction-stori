import { describe, expect, it } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { strictProblems, strictSchema } from "@/src/llm/strict-schema";
import { getPack } from "@/src/packs";
import { StoryPlan } from "@/src/story/plan";
import { PlannerOutputTagged, plannedTags, shortPlannersOf } from "@/src/story/planner";
import {
  BONDS,
  BondTagSchema,
  CONTENT_NOTICES,
  ContentNoticeSchema,
  ENDINGS,
  EndingTagSchema,
  ERAS,
  EraTagSchema,
  KIND_TAGS,
  KindTagSchema,
  MOODS,
  MoodTagSchema,
  PACES,
  PaceTagSchema,
  PLOTS,
  PlotTagSchema,
  PROTAGONISTS,
  ProtagonistTagSchema,
  RATING_MARKS,
  SETTINGS,
  SettingTagSchema,
  STAKES,
  StakeTagSchema,
  StoryTagsSchema,
  STRUCTURES,
  StructureTagSchema,
  THEMES,
  ThemeTagSchema,
  TROPES,
  TropeTagSchema,
  checkTags,
  type StoryTags,
} from "@/src/story/tags";

const baseTags = (overrides: Partial<StoryTags> = {}): StoryTags => ({
  kind: ["Magic system"],
  moods: ["Cosy", "Lighthearted"],
  pace: ["Steady"],
  era: ["Contemporary"],
  setting: [],
  themes: ["Loyalty"],
  bonds: [],
  tropes: [],
  plot: [],
  stakes: ["Reputation or honour"],
  protagonist: [],
  structure: [],
  ending: ["Happy"],
  notices: [],
  ...overrides,
});

describe("story tags", () => {
  it("accepts tags only from the closed lists", () => {
    expect(KindTagSchema.options).toEqual([
      "Magic system",
      "Dragons",
      "Space",
      "Artificial intelligence",
      "Haunting",
      "Monsters",
      "Whodunit",
      "Locked room",
      "Slow burn",
      "Forced proximity",
      "Conspiracy",
      "Countdown",
      "Treasure hunt",
      "Expedition",
      "Real historical figures",
      "Historical events",
      "Character study",
      "Moral ambiguity",
      "Satire",
      "Farce",
      "Personal crisis",
      "Public scandal",
      "Everyday routine",
      "Neighbours",
      "Battlefield",
      "Home front",
      "Frontier",
      "Gold rush",
      "Gods and spirits",
      "Folk tale retold",
      "Election or coup",
      "Diplomacy",
      "Team",
      "Tournament",
      "Leaving home",
      "First real responsibility",
      "Generations",
      "Inheritance",
      "Stranded",
      "Disaster",
      "Surveillance state",
      "Rebellion",
      "Ordinary magic",
      "Dreamlike town",
    ]);
    expect(MoodTagSchema.options).toEqual([
      "Cosy",
      "Lighthearted",
      "Funny",
      "Wry",
      "Hopeful",
      "Tender",
      "Melancholy",
      "Emotional",
      "Tense",
      "Eerie",
      "Dark",
      "Grim",
    ]);
    expect(PaceTagSchema.options).toEqual(["Slow", "Steady", "Fast"]);
    expect(EraTagSchema.options).toEqual([
      "Ancient",
      "Medieval",
      "Early modern",
      "Regency",
      "Victorian",
      "Early 20th century",
      "Mid-century",
      "Contemporary",
      "Future",
    ]);
    expect(SettingTagSchema.options).toEqual(["City", "Countryside", "Coast or island", "At sea", "Court or palace", "School or university", "Workplace"]);
    expect(ThemeTagSchema.options).toEqual(["Family secrets", "Ambition", "Loyalty", "Betrayal", "Redemption", "Second chances", "Grief", "Justice"]);
    expect(BondTagSchema.options).toEqual(["Mentorship", "Partners in crime", "Unlikely alliance", "Siblings", "Old friends"]);
    expect(TropeTagSchema.options).toEqual(["Enemies to lovers", "Found family", "Chosen one", "Reluctant hero", "Mistaken identity"]);
    expect(PlotTagSchema.options).toEqual(["Escape", "Rescue", "Pursuit", "Heist", "Quest"]);
    expect(StakeTagSchema.options).toEqual(["Life or death", "A community at risk", "Freedom", "Reputation or honour", "A fortune or livelihood", "A nation or world"]);
    expect(ProtagonistTagSchema.options).toEqual(["Investigator", "Soldier", "Outlaw", "Scholar or artist", "Parent", "Anti-hero", "Queer lead", "Teen"]);
    expect(StructureTagSchema.options).toEqual(["Many choices", "Few choices", "Several endings", "Puzzles"]);
    expect(EndingTagSchema.options).toEqual(["Happy", "Bittersweet", "Open", "Unhappy"]);
    expect(ContentNoticeSchema.options).toEqual([
      "Violence (not graphic)",
      "Death of a character",
      "Self-harm or suicide",
      "Abuse (off page)",
      "Sexual content (not explicit)",
      "Sexual assault (off page)",
      "Kidnapping or captivity",
      "Torture (off page)",
      "Drugs or alcohol",
      "Strong language",
      "Animal harm",
      "Child in danger",
      "Racism or slurs",
      "War or atrocity",
    ]);

    expect(KIND_TAGS).toHaveLength(44);
    expect(
      [MOODS, PACES, ERAS, SETTINGS, THEMES, BONDS, TROPES, PLOTS, STAKES, PROTAGONISTS, STRUCTURES, ENDINGS]
        .flat()
        .length,
    ).toBe(76);
    expect(CONTENT_NOTICES).toHaveLength(14);
    expect(RATING_MARKS).toEqual({ Tense: "T", Eerie: "T", Teen: "T", Dark: "A", Grim: "A" });
    expect(StoryTagsSchema.safeParse(baseTags()).success).toBe(true);
    expect(checkTags({ ...baseTags(), kind: ["Fantasy"] }, "adults")).toBeNull();
    expect(checkTags({ ...baseTags(), moods: ["Cosy", "Unknown"] }, "adults")).toBeNull();
    expect(checkTags({ ...baseTags(), extra: [] }, "adults")).toBeNull();
    expect(checkTags({ ...baseTags(), pace: "Fast" }, "adults")).toBeNull();
  });

  it("checkTags enforces the counts, the rating gate and the teen rule", () => {
    const valid = baseTags();
    expect(checkTags(valid, "everyone")).toEqual(valid);
    expect(checkTags({ ...valid, kind: ["Magic system", "Dragons"], moods: ["Cosy", "Lighthearted", "Funny"], themes: ["Loyalty", "Justice"] }, "everyone")).not.toBeNull();

    for (const missing of [
      { ...valid, pace: [] },
      { ...valid, ending: [] },
      { ...valid, era: [] },
      { ...valid, moods: ["Cosy"] },
      { ...valid, themes: [] },
      { ...valid, kind: [] },
      { ...valid, stakes: [] },
    ]) {
      expect(checkTags(missing, "adults")).toBeNull();
    }

    for (const overLimit of [
      { ...valid, moods: ["Cosy", "Lighthearted", "Funny", "Wry"] },
      { ...valid, themes: ["Loyalty", "Justice", "Grief"] },
      { ...valid, kind: ["Magic system", "Dragons", "Ordinary magic"] },
      { ...valid, setting: ["City", "Workplace"] },
      { ...valid, bonds: ["Mentorship", "Siblings"] },
      { ...valid, tropes: ["Found family", "Chosen one", "Reluctant hero"] },
      { ...valid, plot: ["Escape", "Quest"] },
      { ...valid, protagonist: ["Investigator", "Soldier"] },
      { ...valid, structure: ["Many choices", "Few choices", "Puzzles"] },
      { ...valid, notices: ["Violence (not graphic)", "Death of a character", "Self-harm or suicide", "Abuse (off page)", "Strong language", "War or atrocity"] },
    ]) {
      expect(checkTags(overLimit, "adults")).toBeNull();
    }

    const twelveDescriptive = {
      ...valid,
      setting: ["City"],
      bonds: ["Mentorship"],
      tropes: ["Found family"],
      plot: ["Escape"],
    };
    expect(checkTags({ ...twelveDescriptive, notices: ["Violence (not graphic)", "Death of a character", "Self-harm or suicide", "Abuse (off page)", "Strong language"] }, "adults")).not.toBeNull();
    expect(checkTags({ ...twelveDescriptive, protagonist: ["Investigator"] }, "adults")).toBeNull();
    expect(checkTags({ ...valid, moods: ["Cosy", "Cosy"] }, "adults")).toBeNull();

    for (const tag of ["Tense", "Eerie"] as const) {
      expect(checkTags({ ...valid, moods: ["Cosy", tag] }, "everyone")).toBeNull();
      expect(checkTags({ ...valid, moods: ["Cosy", tag] }, "teens")).not.toBeNull();
      expect(checkTags({ ...valid, moods: ["Cosy", tag] }, "adults")).not.toBeNull();
    }
    for (const tag of ["Dark", "Grim"] as const) {
      expect(checkTags({ ...valid, moods: ["Cosy", tag] }, "everyone")).toBeNull();
      expect(checkTags({ ...valid, moods: ["Cosy", tag] }, "teens")).toBeNull();
      expect(checkTags({ ...valid, moods: ["Cosy", tag] }, "adults")).not.toBeNull();
    }
    expect(checkTags({ ...valid, protagonist: ["Teen"] }, "everyone")).toBeNull();
    expect(checkTags({ ...valid, protagonist: ["Teen"] }, "teens")).not.toBeNull();
    expect(checkTags({ ...valid, protagonist: ["Teen"], kind: ["Slow burn"] }, "teens")).toBeNull();
    expect(checkTags({ ...valid, protagonist: ["Teen"], kind: ["Forced proximity"] }, "teens")).toBeNull();
    expect(checkTags({ ...valid, protagonist: ["Teen"], tropes: ["Enemies to lovers"] }, "teens")).toBeNull();
    expect(checkTags({ ...valid, protagonist: ["Teen"], tropes: ["Found family"] }, "teens")).not.toBeNull();
  });
});

describe("tags in planned and stored stories", () => {
  it("a plan without tags still parses, and malformed stored tags read as untagged", () => {
    const plan = StoryPlan.parse(PLAN);
    expect(plan.tags).toBeUndefined();
    expect(StoryPlan.parse({ ...plan, tags: baseTags() }).tags).toEqual(baseTags());
    expect(StoryPlan.parse({ ...plan, tags: { kind: ["Fantasy"] } }).tags).toBeUndefined();
  });

  it("the planner keeps only tags that pass for the world's rating, and malformed tags never fail its answer", () => {
    expect(PlannerOutputTagged.shape.tags.parse({ kind: ["Fantasy"] })).toBeUndefined();
    expect(PlannerOutputTagged.shape.tags.parse("{}")).toBeUndefined();
    expect(plannedTags(baseTags({ moods: ["Cosy", "Dark"] }), "teens")).toBeUndefined();
    expect(plannedTags(baseTags({ moods: ["Cosy", "Dark"] }), "adults")).toEqual(baseTags({ moods: ["Cosy", "Dark"] }));
    expect(plannedTags(undefined, "adults")).toBeUndefined();
    expect(plannedTags(baseTags(), null)).toBeUndefined();
  });

  it("the tagged short planner's answer schema is in the subset a strict structured call takes", () => {
    const { wire } = strictSchema(shortPlannersOf(getPack("genre", "mystery")!).plan.schema);
    expect(strictProblems(wire)).toEqual([]);
  });
});
