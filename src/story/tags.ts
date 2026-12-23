import { z } from "zod";
import { RATINGS, type Rating } from "@/src/world/operations";

/** Two content tags for each kind; the kind names themselves are not tags. */
export const KIND_TAGS = [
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
] as const;

export const MOODS = [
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
] as const;
export const PACES = ["Slow", "Steady", "Fast"] as const;
export const ERAS = [
  "Ancient",
  "Medieval",
  "Early modern",
  "Regency",
  "Victorian",
  "Early 20th century",
  "Mid-century",
  "Contemporary",
  "Future",
] as const;
export const SETTINGS = ["City", "Countryside", "Coast or island", "At sea", "Court or palace", "School or university", "Workplace"] as const;
export const THEMES = ["Family secrets", "Ambition", "Loyalty", "Betrayal", "Redemption", "Second chances", "Grief", "Justice"] as const;
export const BONDS = ["Mentorship", "Partners in crime", "Unlikely alliance", "Siblings", "Old friends"] as const;
export const TROPES = ["Enemies to lovers", "Found family", "Chosen one", "Reluctant hero", "Mistaken identity"] as const;
export const PLOTS = ["Escape", "Rescue", "Pursuit", "Heist", "Quest"] as const;
export const STAKES = ["Life or death", "A community at risk", "Freedom", "Reputation or honour", "A fortune or livelihood", "A nation or world"] as const;
export const PROTAGONISTS = ["Investigator", "Soldier", "Outlaw", "Scholar or artist", "Parent", "Anti-hero", "Queer lead", "Teen"] as const;
export const STRUCTURES = ["Many choices", "Few choices", "Several endings", "Puzzles"] as const;
export const ENDINGS = ["Happy", "Bittersweet", "Open", "Unhappy"] as const;
export const CONTENT_NOTICES = [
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
] as const;

export const KindTagSchema = z.enum(KIND_TAGS);
export const MoodTagSchema = z.enum(MOODS);
export const PaceTagSchema = z.enum(PACES);
export const EraTagSchema = z.enum(ERAS);
export const SettingTagSchema = z.enum(SETTINGS);
export const ThemeTagSchema = z.enum(THEMES);
export const BondTagSchema = z.enum(BONDS);
export const TropeTagSchema = z.enum(TROPES);
export const PlotTagSchema = z.enum(PLOTS);
export const StakeTagSchema = z.enum(STAKES);
export const ProtagonistTagSchema = z.enum(PROTAGONISTS);
export const StructureTagSchema = z.enum(STRUCTURES);
export const EndingTagSchema = z.enum(ENDINGS);
export const ContentNoticeSchema = z.enum(CONTENT_NOTICES);

export const StoryTagsSchema = z.strictObject({
  kind: z.array(KindTagSchema),
  moods: z.array(MoodTagSchema),
  pace: z.array(PaceTagSchema),
  era: z.array(EraTagSchema),
  setting: z.array(SettingTagSchema),
  themes: z.array(ThemeTagSchema),
  bonds: z.array(BondTagSchema),
  tropes: z.array(TropeTagSchema),
  plot: z.array(PlotTagSchema),
  stakes: z.array(StakeTagSchema),
  protagonist: z.array(ProtagonistTagSchema),
  structure: z.array(StructureTagSchema),
  ending: z.array(EndingTagSchema),
  notices: z.array(ContentNoticeSchema),
});
export type StoryTags = z.infer<typeof StoryTagsSchema>;

type DescriptiveTag =
  | z.infer<typeof KindTagSchema>
  | z.infer<typeof MoodTagSchema>
  | z.infer<typeof PaceTagSchema>
  | z.infer<typeof EraTagSchema>
  | z.infer<typeof SettingTagSchema>
  | z.infer<typeof ThemeTagSchema>
  | z.infer<typeof BondTagSchema>
  | z.infer<typeof TropeTagSchema>
  | z.infer<typeof PlotTagSchema>
  | z.infer<typeof StakeTagSchema>
  | z.infer<typeof ProtagonistTagSchema>
  | z.infer<typeof StructureTagSchema>
  | z.infer<typeof EndingTagSchema>;

/** [T] tags need a teens-or-adults world; [A] tags need an adults world. */
export const RATING_MARKS: Partial<Record<DescriptiveTag, "T" | "A">> = {
  Tense: "T",
  Eerie: "T",
  Teen: "T",
  Dark: "A",
  Grim: "A",
};

/** Returns a closed, count-valid tag set, or null when any rule is violated. */
export function checkTags(tags: unknown, rating: Rating): StoryTags | null {
  const parsed = StoryTagsSchema.safeParse(tags);
  if (!parsed.success || !RATINGS.includes(rating)) return null;

  const selected = parsed.data;
  const groups = Object.values(selected);
  if (groups.some((group) => new Set(group).size !== group.length)) return null;

  if (
    selected.pace.length !== 1 ||
    selected.ending.length !== 1 ||
    selected.era.length !== 1 ||
    selected.moods.length < 2 ||
    selected.moods.length > 3 ||
    selected.themes.length < 1 ||
    selected.themes.length > 2 ||
    selected.kind.length < 1 ||
    selected.kind.length > 2 ||
    selected.stakes.length !== 1 ||
    selected.setting.length > 1 ||
    selected.bonds.length > 1 ||
    selected.tropes.length > 2 ||
    selected.plot.length > 1 ||
    selected.protagonist.length > 1 ||
    selected.structure.length > 2 ||
    selected.notices.length > 5
  ) {
    return null;
  }

  const descriptiveCount =
    selected.kind.length +
    selected.moods.length +
    selected.pace.length +
    selected.era.length +
    selected.setting.length +
    selected.themes.length +
    selected.bonds.length +
    selected.tropes.length +
    selected.plot.length +
    selected.stakes.length +
    selected.protagonist.length +
    selected.structure.length +
    selected.ending.length;
  if (descriptiveCount > 12) return null;

  const ratedTags: DescriptiveTag[] = [...selected.moods, ...selected.protagonist];
  if (
    ratedTags.some((tag) => {
      const mark = RATING_MARKS[tag];
      return mark === "T" ? rating === "everyone" : mark === "A" && rating !== "adults";
    })
  ) {
    return null;
  }

  if (
    selected.protagonist.includes("Teen") &&
    (selected.kind.includes("Slow burn") ||
      selected.kind.includes("Forced proximity") ||
      selected.tropes.includes("Enemies to lovers"))
  ) {
    return null;
  }

  return selected;
}
