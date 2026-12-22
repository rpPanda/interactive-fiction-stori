// The story the agent.showrunner set plans a part of: the medium fixture (fixtures/stories/long.ts: ten chapters in four parts, three
// choices after every chapter) set in the Lantern Keepers world (eval/golden/agent.casting/world.ts), with its two leading people,
// the detective and his friend, played by Captain Harrow and Agnes Pell. Everything else stays as the fixture has it; the story's
// words about Baker Street and Holmes read as the harbour's. Synthetic: the story is made to be planned a part of, not to be read.
import { syntheticPlanV2 } from "@/fixtures/stories/long";
import { namedSpinePrompt, type PartOutputWithTurns, type SpineWithTurns } from "@/src/story/planner-long";

const RENAMES: [RegExp, string][] = [
  [/Sherlock Holmes/g, "Captain Harrow"],
  [/Holmes/g, "Harrow"],
  [/Dr\. Watson/g, "Agnes Pell"],
  [/Watson/g, "Agnes"],
  [/221B Baker Street/g, "the Blue Lantern"],
  [/Baker Street/g, "the harbour steps"],
];
const WORLD_NAMES: Record<string, string> = { holmes: "Captain Harrow", watson: "Agnes Pell" };

const renamed = <T>(value: T): T => JSON.parse(RENAMES.reduce((text, [from, to]) => text.replace(from, to), JSON.stringify(value)));

/** The story's spine and each part's planned output as the fixture has them, with the rest of the plan in the Lantern world. */
export function evalStory() {
  const plan = renamed(syntheticPlanV2("medium"));
  const { acts, actions, parts = [] } = plan;
  // The spine is everything the plan holds but its chapters, its choices and its parts, which are given again below.
  const rest: Record<string, unknown> = { ...plan };
  for (const key of ["acts", "actions", "parts", "book", "length", "canon"]) delete rest[key];
  const last = acts.length - 1;
  const inPart = (p: { from: number; to: number }) => actions.filter((a) => a.after >= p.from && a.after <= Math.min(p.to, last));
  const turnActs = acts.map((act) => {
    const { beats, ...chapter } = act;
    // The legacy plan has one coarse beat per chapter; the current long-story brief needs a second, distinct turn.
    const turns = beats.length === 1 && act.hook ? [...beats, act.hook] : beats;
    return {
      ...chapter,
      throughline: {
        want: plan.stakes ?? plan.hook,
        personalStake: plan.stakes ?? plan.hook,
        opposition: plan.question,
        change: act.hook ?? beats.at(-1) ?? act.place,
      },
      turns: turns.map((event) => ({
        event,
        situationChange: event,
        viewpointWant: plan.stakes ?? plan.hook,
        obstacle: plan.question,
        characterSubtext: [],
      })),
    };
  });
  const spine = (namedSpinePrompt.schema.parse({
    reasoning: "The fixture's spine.",
    spine: {
      ...rest,
      cast: plan.cast.map((c) => ({ ...c, worldName: WORLD_NAMES[c.key] ?? null })),
      parts: parts.map((p) => ({
        ...p,
        chapters: turnActs.filter((a) => a.number >= p.from && a.number <= p.to),
        findsClues: [...new Set(inPart(p).flatMap((a) => a.effects.clues))],
      })),
    },
  }) as { reasoning: string; spine: SpineWithTurns }).spine;
  const planned: PartOutputWithTurns[] = parts.map((p) => ({ reasoning: "A part of the fixture.", chapters: turnActs.filter((a) => a.number >= p.from && a.number <= p.to), actions: inPart(p) }));
  return { spine, planned };
}
