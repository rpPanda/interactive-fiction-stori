// SYNTHETIC FIXTURE: medium and novel plans built in code from the settlement fixture's cast, secrets, clues and
// telling, with no model. They have the shape a planner must produce for a longer story (parts, three actions after
// every chapter, clues spread across it, costs on about a third of the actions) so the engine can be tested at length.
import { fromV2, type ActionV2 as Action, type StoryPlanV2 as StoryPlan } from "@/src/story/plan-v2";
import { PLAN_V2 as SETTLEMENT } from "./settlement";

export { SETTINGS } from "./settlement";

type Act = StoryPlan["acts"][number];
type Stage = { place: string; time: string; present: string[]; beat: string; hook: string; deed: string; course: string; gate: string };

/** One stage for each chapter before the last of a novel (19). A medium story takes every other one. */
const STAGES: Stage[] = [
  settlementStage(),
  { place: "Mr. Hurd's office, Chancery Lane", time: "Thursday morning", present: ["hurd"], beat: "Mr. Hurd asks, softly, for her account of Tuesday night, and writes it in his day-book.", hook: "As she leaves, Hester sees that the side door has been newly oiled.", deed: "Hester tells Mr. Hurd only what he already knows", course: "Walk the lane behind the shop and look at the side door", gate: "Hester asks the porter who else holds a key" },
  { place: "The copying-room at Hurd's", time: "Thursday afternoon", present: ["ned"], beat: "Ned Kettle copies badly all afternoon and coughs into his sleeve whenever Hester looks up.", hook: "Ned leaves early, and for the first time in a year he does not say where he is going.", deed: "Hester covers Ned's work so that no one notices", course: "Follow Ned down the Strand when he leaves", gate: "Hester puts what she knows to Ned, kindly" },
  { place: "Farrant and Royce, Lincoln's Inn Fields", time: "Friday morning", present: ["lisle", "farrant"], beat: "Mr. Farrant receives her with a dry courtesy and does not offer her a chair.", hook: "On the stairs Lisle presses a card into her hand with an address she does not know.", deed: "Hester asks Mr. Farrant to wait before he judges", course: "Go to the address on Lisle's card", gate: "Hester lays what she has found before Mr. Lisle" },
  { place: "Lisle's lodgings off Fetter Lane", time: "Friday evening", present: ["lisle"], beat: "The rooms are small and tidy, and Lisle is half pleased and half dismayed to see her.", hook: "A letter lies face down on the mantel, and Lisle covers it with his hand.", deed: "Hester asks him plainly where he was on Tuesday", course: "Stay and talk until he lets something slip", gate: "Hester tells him what she saw in the grate at Hurd's" },
  { place: "A coffee-house in Fleet Street", time: "Saturday morning", present: ["watson"], beat: "Dr. Watson, on an errand of his own, recognises her and sits down at her table without being asked.", hook: "Watson says Holmes has been to Chancery Lane in the night, and will say no more.", deed: "Hester tells Dr. Watson everything", course: "Ask Dr. Watson what Holmes made of the lane", gate: "Hester gives Dr. Watson what she found to carry to Holmes" },
  { place: "The Strand", time: "Saturday afternoon", present: [], beat: "A pawnbroker's window holds a rank of law-books, a clerk's inkstand, and a tray of old keys.", hook: "A man she knows from the shop comes out of the pawnbroker's with his collar turned up.", deed: "Hester goes into the pawnbroker's and asks to see the books", course: "Wait across the street and see who comes out next", gate: "Hester shows the pawnbroker what she holds and asks him to look back" },
  { place: "Hurd's shop, after hours", time: "Monday evening", present: ["hurd", "ned"], beat: "The shop is shut, and through the glass Hester sees Mr. Hurd and Ned talking low at the counter.", hook: "Hurd turns his head and looks straight at the window, though she is in the dark.", deed: "Hester lets herself in by the side door", course: "Watch from the yard until they part", gate: "Hester knocks and says she has something Mr. Hurd will want" },
  { place: "Baker Street", time: "Tuesday morning", present: ["holmes", "watson"], beat: "Holmes receives her standing at the window, his back to the room, and asks her to begin again from the stair.", hook: "Holmes turns and says that someone has been in his rooms since yesterday.", deed: "Hester tells Holmes every particular, even those she would rather keep back", course: "Ask Holmes what he has found in Chancery Lane", gate: "Hester lays her proofs on Holmes's table" },
  { place: "The cab-rank at Charing Cross", time: "Tuesday evening", present: ["watson"], beat: "A cabman will talk for a shilling, and says a very large gentleman hired him twice this month for Chancery Lane.", hook: "The cabman names the inn at which the large gentleman waits for his fares.", deed: "Hester pays the cabman and listens", course: "Ask the other cabmen on the rank", gate: "Hester describes the shop to the cabman and asks if he knows it" },
  { place: "A railway inn at Waterloo", time: "Wednesday morning", present: ["roylott"], beat: "Dr. Roylott fills the doorway of the inn parlour and says he has been expecting her.", hook: "Roylott says the settlement is where it ought to be, and that a clerk should mind her place.", deed: "Hester stands her ground and says nothing of Holmes", course: "Hester sits down uninvited and asks what he wants", gate: "Hester lets Roylott see that she knows what the paper was worth" },
  { place: "The river steps at Blackfriars", time: "Wednesday evening", present: ["ned"], beat: "Ned, grey and sweating, is sitting on the steps with his head in his hands.", hook: "Ned says he is going away, and that she would do well to do the same.", deed: "Hester sits beside him and says nothing", course: "Hester walks him to a doctor", gate: "Hester says what she knows and tells him he is not the one she wants" },
  { place: "Hurd's day-room", time: "Thursday morning", present: ["hurd"], beat: "Mr. Hurd, in his buttoned coat, speaks of the good name of the house and of his young people.", hook: "A creditor's boy waits in the passage, and Mr. Hurd tells Hester to go home.", deed: "Hester goes home as she is told", course: "Hester stays, and finds work to do near the door", gate: "Hester mentions the green ink, mildly, as if in passing" },
  { place: "Lisle's office at Farrant and Royce", time: "Thursday afternoon", present: ["lisle", "farrant"], beat: "Lisle shows her, without being asked, a ledger that proves he was in Hay's Wharf on the night.", hook: "Mr. Farrant has seen them through the glass, and sends for Lisle alone.", deed: "Hester takes the ledger away to read", course: "Hester asks Lisle what he is afraid Farrant will think", gate: "Hester asks Lisle why he never mentioned the key before" },
  { place: "A Whitechapel lodging-house", time: "Friday night", present: ["ned"], beat: "Ned has taken a bed under another name, and opens the door a hand's breadth.", hook: "Ned says that the gentleman who paid him is a large man with a hunting-crop.", deed: "Hester gives Ned what money she has", course: "Hester takes Ned to Baker Street at once", gate: "Hester asks Ned to say it again in front of Dr. Watson" },
  { place: "Mr. Farrant's private room", time: "Saturday morning", present: ["farrant", "holmes"], beat: "Holmes is already there, courteous to Farrant and curt with the room's clock.", hook: "Farrant asks Hester to wait in the outer office while the two of them speak.", deed: "Hester waits as she is asked", course: "Hester listens at the door", gate: "Hester sends in her papers by the clerk" },
  { place: "The outer office, Lincoln's Inn Fields", time: "Saturday noon", present: ["lisle"], beat: "Lisle sits with her an hour and neither speaks of the card or the ledger; both are aware of it.", hook: "Holmes comes out alone, and says that Hester must choose her day.", deed: "Hester asks Lisle for his word that he will stand by her", course: "Hester says she would sooner be alone", gate: "Hester gives Lisle one of her clues to keep" },
  { place: "The road to Stoke Moran", time: "Sunday", present: ["watson", "roylott"], beat: "The train is empty, and at the village station Dr. Roylott's trap stands waiting for no one.", hook: "The trap goes past without stopping, and the driver does not look at her.", deed: "Hester walks to the manor and asks for Miss Stoner", course: "Hester asks at the village inn who lives at the manor now", gate: "Hester sends Miss Stoner a note by the post-boy, with her name" },
  { place: "The inn at Stoke Moran", time: "Sunday evening", present: ["roylott"], beat: "The landlord says the manor has been shut up all week, and that the young lady keeps her room.", hook: "On the stair Hester hears a slow step in the dark yard, and then no sound at all.", deed: "Hester takes a room for the night", course: "Hester goes out to the yard to see who whistles", gate: "Hester asks the landlord to carry a message to Holmes" },
];

function settlementStage(): Stage {
  const [first] = SETTLEMENT.acts;
  return {
    place: first.place,
    time: first.time,
    present: first.present,
    beat: first.beats[0],
    hook: first.hook!,
    deed: "Hester stays late and searches the copying-room herself",
    course: "Follow Ned Kettle, the junior clerk, when he goes out tonight",
    gate: "Hester says nothing to anyone and watches the shop for a day",
  };
}

const COSTS = [
  "Mr. Hurd begins to watch her at her desk.",
  "Ned has stopped looking her in the eye.",
  "Mr. Lisle grows careful when he speaks to her.",
  "Dr. Watson is troubled for her, and shows it.",
  "Someone has been asking after her at her lodgings.",
  "Her landlady says she is out too late.",
  "Mr. Farrant's clerks have begun to whisper when she passes.",
  "Dr. Roylott now knows where she sleeps.",
  "Holmes thinks the less of her for a lie she told.",
  "Her brother Kit writes, afraid of what he has heard.",
];

/** Extra clues beyond the settlement's four, in the order a story finds them. */
const EXTRA_CLUES: StoryPlan["clues"] = [
  { key: "pawn-ticket", text: "A pawnbroker's ticket for a lawyer's fair copy lies in the pocket of a coat left on a hook in the passage.", meaning: "The settlement was sold for money within the day it was taken.", pointsTo: "means" },
  { key: "ned-new-coat", text: "Ned has a new coat and a silver watch he cannot account for.", meaning: "Ned was paid by someone else, and spent it without care.", pointsTo: "false-suspect" },
  { key: "day-book", text: "A page of Mr. Hurd's day-book for the week of the theft has been cut out with a razor.", meaning: "Hurd's own accounts would have shown what he owed and to whom.", pointsTo: "motive" },
  { key: "green-wrapper", text: "A scrap of blotting-paper with a green stain lies under the counter, next to a gold sovereign.", meaning: "It matches the paper Ned was paid in, and Hurd's ink.", pointsTo: "culprit" },
];

const PARTS = {
  medium: [
    { title: "The Missing Copy", from: 1, to: 3, purpose: "Hester learns what is gone and who might be blamed, and takes her first steps." },
    { title: "The Shop and Its People", from: 4, to: 6, purpose: "The suspicion narrows onto the people near her, and she is made to trust some of them." },
    { title: "Baker Street", from: 7, to: 8, purpose: "Holmes comes in, and what Hester has gathered is put to the test." },
    { title: "The Reckoning", from: 9, to: 10, purpose: "Everything she has is brought to the point where she must name someone or no one." },
  ],
  novel: [
    { title: "The Missing Copy", from: 1, to: 3, purpose: "Hester learns what is gone and who might be blamed, and takes her first steps." },
    { title: "The Shop and Its People", from: 4, to: 7, purpose: "The suspicion narrows onto the people near her, and she is made to trust some of them." },
    { title: "Baker Street", from: 8, to: 10, purpose: "Holmes comes in, and what Hester has gathered is put to the test." },
    { title: "Upper Swandam Lane", from: 11, to: 14, purpose: "The trail leaves the shop for the river and the lodging-houses, and the cost of it begins to tell." },
    { title: "The Stoke Moran Road", from: 15, to: 17, purpose: "The man behind the sale is close, and Hester goes where he lives." },
    { title: "The Reckoning", from: 18, to: 20, purpose: "Everything she has is brought to the point where she must name someone or no one." },
  ],
} satisfies Record<"medium" | "novel", StoryPlan["parts"]>;

/**
 * A deterministic medium (10 chapters, 4 parts) or novel (20 chapters, 6 parts) plan of the settlement story. After
 * every chapter but the last choice there are three actions: an open deed, an open course, and one that needs a clue
 * found earlier or a flag set earlier in its part. The last choice names the culprit, an innocent suspect, or no one.
 */
export function syntheticPlanV2(length: "medium" | "novel"): StoryPlan {
  const chapters = length === "medium" ? 10 : 20;
  const last = chapters - 1;
  const usable = chapters - 2;
  const parts = PARTS[length];
  const stageOf = (chapter: number) => STAGES[length === "medium" ? Math.min(chapter * 2 - 2, STAGES.length - 1) : chapter - 1];

  const known = [...SETTLEMENT.clues, ...EXTRA_CLUES];
  const order = ["unbolted-door", "lisle-key", "debt-letter", "green-ink", "pawn-ticket", "ned-new-coat", "day-book", "green-wrapper"];
  const used = (length === "medium" ? order.slice(0, 5) : order).map((k) => known.find((c) => c.key === k)!);
  const finders = used.map((c, i) => ({ key: c.key, deed: 1 + Math.floor((i * usable) / used.length), course: Math.min(usable, 2 + Math.floor((i * usable) / used.length)) }));

  const acts: Act[] = Array.from({ length: chapters }, (_, i) => {
    const number = i + 1;
    if (number === chapters) return { ...SETTLEMENT.acts[2], number };
    const stage = stageOf(number);
    if (number === 1) return { ...SETTLEMENT.acts[0], number };
    return { number, place: stage.place, time: stage.time, present: stage.present, beats: [stage.beat], mustNot: ["Do not show who is behind it, or why."], hook: stage.hook };
  });

  const actions: Action[] = [];
  const clueGate = (chapter: number) => {
    const earlier = finders.filter((f) => f.deed < chapter);
    return earlier.length ? earlier[chapter % earlier.length].key : null;
  };
  const flagOf = (partIndex: number) => `part-${partIndex + 1}-lead`;
  const hasFlag = (partIndex: number) => parts[partIndex].from + 1 <= Math.min(parts[partIndex].to, last - 1);

  for (let chapter = 1; chapter <= last - 1; chapter++) {
    const stage = stageOf(chapter);
    const next = acts[chapter];
    const partIndex = parts.findIndex((p) => chapter >= p.from && chapter <= p.to);
    const part = parts[partIndex];
    const found = (kind: "deed" | "course") => finders.filter((f) => f[kind] === chapter).map((f) => f.key);
    const cost = (idx: number) => ((chapter + idx) % 3 === 0 ? COSTS[chapter % COSTS.length] : null);
    const flagHere = chapter === part.from && hasFlag(partIndex);
    const within = chapter - part.from;
    let requires: Action["requires"] = { clues: [], flags: [] };
    if (chapter > 1) {
      const clue = clueGate(chapter);
      const useFlag = hasFlag(partIndex) && within >= 1 && (within % 2 === 1 || !clue);
      if (useFlag) requires = { clues: [], flags: [flagOf(partIndex)] };
      else if (clue) requires = { clues: [clue], flags: [] };
    }
    const make = (idx: number, kind: Action["kind"], label: string, place: string | null, clueKeys: string[], flags: string[], req: Action["requires"]): Action => ({
      key: `c${chapter}-${["deed", "course", "gated"][idx]}`,
      after: chapter,
      kind,
      label,
      accuses: null,
      requires: req,
      effects: { clues: clueKeys, flags, cost: cost(idx) },
      outcome: `${label}. What it comes to is the next chapter's business.`,
      place,
      present: [],
    });
    const open = { clues: [], flags: [] };
    actions.push(
      make(0, "deed", stage.deed, null, found("deed"), flagHere ? [flagOf(partIndex)] : [], open),
      make(1, "course", stage.course, `${next.place}, by another road`, found("course"), [], open),
      make(2, "deed", stage.gate, `${next.place}, with what she now knows in hand`, [], [], requires),
    );
  }

  actions.push(
    {
      key: "name-hurd",
      after: last,
      kind: "deed",
      label: "Hester names Mr. Hurd to his face, with all she has found",
      accuses: "hurd",
      requires: { clues: [], flags: [] },
      effects: { clues: [], flags: [], cost: null },
      outcome: "Hester names Mr. Hurd before them all.",
      place: null,
      present: [],
    },
    {
      key: "name-lisle",
      after: last,
      kind: "course",
      label: "Hester takes her doubts of Mr. Lisle to Mr. Farrant",
      accuses: "lisle",
      requires: { clues: [], flags: [] },
      effects: { clues: [], flags: [], cost: "Lisle is sent home from Farrant and Royce while it is looked into, and does not write to her." },
      outcome: "Hester tells Mr. Farrant that Lisle sold the settlement.",
      place: "Mr. Farrant's room at Farrant and Royce",
      present: ["farrant"],
    },
    {
      key: "name-no-one",
      after: last,
      kind: "deed",
      label: "Hester says nothing, and waits for Mr. Holmes",
      accuses: null,
      requires: { clues: [], flags: [] },
      effects: { clues: [], flags: [], cost: null },
      outcome: "Hester says nothing and waits for Holmes.",
      place: null,
      present: [],
    },
  );

  return {
    ...SETTLEMENT,
    title: length === "medium" ? "The Stoner Settlement, in Ten Chapters" : "The Stoner Settlement, in Twenty Chapters",
    clues: used,
    acts,
    parts,
    actions,
    proofNeeded: length === "medium" ? 3 : 5,
    length,
  };
}

/** The same plan as the engine reads it (version 3). */
export const syntheticPlan = (length: "medium" | "novel") => fromV2(syntheticPlanV2(length));
