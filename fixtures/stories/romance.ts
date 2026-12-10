// HAND-WRITTEN FIXTURES: romance plans in the Pride and Prejudice world, written to the shape the generic planner must
// produce (plan version 3, genre romance@1): a short plan of three chapters and a medium plan of ten in four parts.
// Every route reads to a whole ending, all three tones are reachable, and the love interest is an adult.
import type { CastingMaterial } from "@/src/story/casting";
import type { StoryPlan } from "@/src/story/plan";
import type { Settings } from "@/src/story/state";
import type { WorldMaterial } from "@/src/story/world";

export const ROMANCE_SETTINGS: Settings = {
  protagonist: { name: "Harriet Long", about: "The eldest of five at Purvis Lodge, who decides what people mean before they finish speaking." },
  tone: "wry",
  person: "third",
  canon: "keep",
};

const ROMANCE = { id: "romance", version: 1 } as const;

const cast: StoryPlan["cast"] = [
  {
    key: "ashby",
    name: "Mr. Edmund Ashby",
    part: "a gentleman of Derbyshire, a guest at Netherfield",
    sheet: "Thirty, tall and quiet, with a habit of answering a question after a pause. Speaks plainly and dryly; kind to servants and to dogs, short with flatterers. Walks everywhere he can.",
    worldName: null,
    age: "adult",
    role: "love-interest",
  },
  {
    key: "denny",
    name: "Captain Denny",
    part: "an officer of the militia",
    sheet: "Lively, handsome, a great dancer and a great talker; keeps the neighbourhood supplied with news and is never quite sure of his facts. Flatters whoever stands nearest.",
    worldName: "Captain Denny",
    age: "adult",
    role: "rival",
  },
  {
    key: "fenwick",
    name: "Mr. Fenwick",
    part: "an attorney of Meryton",
    sheet: "Sixty, smooth, in a snuff-coloured coat. Speaks of 'arrangements' and 'the family's good' and keeps his hands folded over a closed ledger.",
    worldName: null,
    age: "adult",
    role: "obstacle",
  },
  {
    key: "charlotte",
    name: "Charlotte Lucas",
    part: "Harriet's friend, and practical",
    sheet: "Twenty-seven, plain-spoken, kind in an unhurried way. Tells Harriet the truth about her own manner, and about everyone else's, in a level voice.",
    worldName: "Charlotte Lucas",
    age: "adult",
    role: "confidant",
  },
];

const shortActs: StoryPlan["acts"] = [
  {
    number: 1,
    place: "The drawing-room at Netherfield, after dinner",
    time: "A Thursday evening in December, after the cloth is drawn",
    present: ["ashby", "denny", "charlotte"],
    beats: [
      "Harriet is seated beside Mr. Ashby at the card table, and finds his silences easier than other people's talk.",
      "Captain Denny tells the room that Mr. Ashby has 'expectations elsewhere', and Mr. Ashby lets it pass without a word.",
      "Charlotte catches Harriet's eye across the room and says nothing.",
    ],
    mustNot: ["Do not say why Mr. Ashby is at Netherfield or what he owes anyone.", "Do not show Harriet declaring or hiding what she feels."],
    hook: "Mr. Ashby asks whether she walks out in the mornings, and withdraws the question before she can answer.",
  },
  {
    number: 2,
    place: "Purvis Lodge and the road to Meryton",
    time: "The Saturday of the assembly, from noon until the candles are lit",
    present: ["ashby", "denny", "fenwick"],
    beats: [
      "Mrs. Long has settled on the evening as the one for a proposal, and has told no one which.",
      "Mr. Fenwick calls at the Lodge, and Harriet notices how Mr. Ashby crosses the lane to avoid him.",
      "The assembly rooms fill; Captain Denny claims the first two dances.",
    ],
    mustNot: ["Do not explain what passes between Mr. Ashby and Mr. Fenwick.", "Do not settle whom Harriet will dance with last."],
    hook: "The last dance is called, and Mr. Ashby is standing at the far end of the room looking straight at her.",
  },
  {
    number: 3,
    place: "The assembly rooms at Meryton, near midnight",
    time: "The same night, as the fiddlers put up their bows",
    present: ["ashby", "fenwick", "charlotte"],
    beats: [
      "The rooms empty; the candles are snuffed one by one along the wall.",
      "Whatever Harriet has done or left undone since morning is known to the two of them and to Charlotte.",
    ],
    mustNot: [],
    hook: null,
  },
];

const mk = (a: Omit<StoryPlan["actions"][number], "requires" | "present" | "place"> & Partial<Pick<StoryPlan["actions"][number], "place" | "present">>): StoryPlan["actions"][number] => ({
  requires: { reveals: [], flags: [] },
  place: null,
  present: [],
  ...a,
});

const standing = (from: string, toward: string, axis: "trust" | "affection", word: string) => ({ from, toward, axis, word }) as const;

/** The short plan: three chapters, and a way to each tone. The hopeful routes are (find-out, say-plainly), (find-out, write-to-him) and (walk, write-to-him). */
export const ROMANCE_SHORT: StoryPlan = {
  genre: ROMANCE,
  title: "A Winter Assembly",
  hook: "Three dances promised, one withdrawn question, and a gentleman who crosses the lane to avoid his own attorney.",
  question: "Will Harriet Long and Mr. Ashby end up together before the Twelfth Night assembly?",
  stakes: "Her mother has chosen the night of the assembly for a proposal, and Harriet has until the last dance to decide whose.",
  blurb:
    "Hertfordshire, the week before Christmas. Harriet Long is the eldest of five at Purvis Lodge, and her mother has a list. Captain Denny dances beautifully and says what the room wants to hear. Mr. Ashby, a guest at Netherfield, says little, and answers a question after a pause, as though he were weighing the whole neighbourhood in it. By Saturday's assembly, Harriet must decide who has meant what, and whether she can say so first.",
  telling: { mode: "close", viewpoints: [{ name: "Harriet Long", about: ROMANCE_SETTINGS.protagonist.about }], person: "third", span: null },
  cast,
  threads: [
    {
      key: "will-they",
      kind: "will-they",
      question: "Will Harriet Long and Mr. Ashby end up together before the Twelfth Night assembly?",
      answer: {
        target: null,
        text: "Mr. Ashby has loved Harriet since the first card game. His late brother left a debt to Mr. Fenwick, who will call it in unless Ashby marries Fenwick's niece, and Ashby, who has no money to answer it, believes he may not ask a woman without a portion to share a ruin.",
        details: [
          { key: "obstacle", text: "A debt his late brother left to Mr. Fenwick, who will call it in unless Ashby marries the attorney's niece." },
          { key: "hidden-feeling", text: "Ashby loves Harriet, and is holding back out of a sense of what he may honourably ask." },
        ],
      },
      suspects: [],
      reveals: [
        { key: "attorneys-door", text: "Harriet sees Mr. Ashby come out of the attorney's office in Meryton, white to the lips, with a folded paper he does not put away.", meaning: "The paper is Fenwick's demand for the old debt, which binds Ashby to the attorney's terms.", pointsTo: "the-obstacle" },
        { key: "last-dance", text: "Mr. Ashby asks for the last dance and then is not at her side when it is called.", meaning: "He wants it more than he allows himself, and cannot take what he may not pay for.", pointsTo: "their-heart" },
        { key: "lane-and-dog", text: "Harriet watches him lift her youngest sister over the stile and hand her up to the Lodge gate without a word of the compliments the others give.", meaning: "His shyness with her is not coldness: it is care held in check.", pointsTo: "their-heart" },
        { key: "denny-hint", text: "Captain Denny assures her Mr. Ashby is spoken for, and says a lady in Derbyshire has been 'arranged' for him.", meaning: "It is Denny's spite and half-heard gossip, and it points at Fenwick's niece, not at any promise of Ashby's heart.", pointsTo: "the-misreading" },
      ],
      proofNeeded: 2,
      opensIn: 1,
      resolvesIn: 3,
      outcomes: [
        { key: "understood", when: { kind: "revealed", thread: "will-they", atLeast: "proof" }, line: "" },
        { key: "by-events", when: { kind: "not", rule: { kind: "revealed", thread: "will-they", atLeast: "proof" } }, line: "Mr. Fenwick says it aloud at the foot of the stairs, in front of them both: the debt, the niece, the date by which Ashby must answer." },
      ],
    },
  ],
  acts: shortActs,
  actions: [
    mk({
      key: "find-out",
      after: 1,
      kind: "deed",
      label: "Harriet asks Mr. Ashby plainly what brings him to Hertfordshire",
      effects: { reveals: ["last-dance", "lane-and-dog"], flags: [], cost: null, standings: [standing("ashby", "protagonist", "trust", "trusts")] },
      outcome: "He answers, after his usual pause, more truthfully than she expects, and does not look at the fire while he does it.",
    }),
    mk({
      key: "walk",
      after: 1,
      kind: "course",
      label: "Walk out to Oakham Mount at dawn",
      place: "Oakham Mount, at dawn",
      effects: { reveals: ["attorneys-door", "last-dance"], flags: [], cost: null, standings: [standing("protagonist", "ashby", "affection", "fond")] },
      outcome: "She meets him on the road back from Meryton, coming from the attorney's with a face she has not seen on him before.",
    }),
    mk({
      key: "take-denny-arm",
      after: 1,
      kind: "deed",
      label: "Harriet takes Captain Denny's arm for the rest of the evening",
      effects: { reveals: ["denny-hint"], flags: [], cost: "Mr. Ashby keeps his distance for days", standings: [standing("ashby", "protagonist", "affection", "indifferent")] },
      outcome: "Captain Denny talks a great deal; Mr. Ashby plays out his hand at the card table and does not look up.",
    }),
    mk({
      key: "say-plainly",
      after: 2,
      kind: "deed",
      label: "Harriet tells Mr. Ashby plainly what she feels",
      effects: {
        reveals: [],
        flags: [],
        cost: null,
        standings: [standing("ashby", "protagonist", "affection", "fond"), standing("protagonist", "ashby", "affection", "loves")],
      },
      outcome: "She says it in the cloakroom, between one candle and the next, and for once he does not pause before he answers.",
    }),
    mk({
      key: "answer-guardedly",
      after: 2,
      kind: "deed",
      label: "Harriet answers him guardedly, and waits",
      effects: { reveals: [], flags: [], cost: null, standings: [standing("ashby", "protagonist", "trust", "unsure")] },
      outcome: "Her answer is civil and careful, and he takes it, as he takes most things, with a small bow.",
    }),
    mk({
      key: "leave-early",
      after: 2,
      kind: "course",
      label: "Leave the assembly before the last dance",
      place: "The road home from Meryton, in the dark",
      effects: { reveals: [], flags: [], cost: "Meryton talks of her leaving", standings: [standing("protagonist", "ashby", "affection", "indifferent"), standing("ashby", "protagonist", "affection", "indifferent")] },
      outcome: "Charlotte hands her her pelisse and asks nothing, which is worse than if she had.",
    }),
    mk({
      key: "ride-to-netherfield",
      after: 2,
      kind: "course",
      label: "Ride to Netherfield in the morning, uninvited",
      place: "The Netherfield gate, early",
      effects: { reveals: [], flags: [], cost: null, standings: [standing("ashby", "protagonist", "trust", "doubts"), standing("protagonist", "ashby", "affection", "fond")] },
      outcome: "The groom is surprised and Mr. Ashby is not; he is already dressed for the road.",
    }),
    mk({
      key: "write-to-him",
      after: 2,
      kind: "course",
      label: "Send him a note by Charlotte's brother",
      place: "Lucas Lodge, by the fire",
      effects: {
        reveals: [],
        flags: [],
        cost: null,
        standings: [standing("ashby", "protagonist", "affection", "fond"), standing("ashby", "protagonist", "trust", "trusts"), standing("protagonist", "ashby", "affection", "fond")],
      },
      outcome: "She writes it three times and sends the third, and the answer comes back before the tea is cold.",
    }),
  ],
  endings: {
    hopeful: "Mr. Ashby answers Mr. Fenwick in the open, with Harriet beside him and the debt still owing, and the neighbourhood has something to say about it for a month. They walk home in the dark, neither of them quite sure of the road and both of them certain of the company.",
    bittersweet: "Something is understood and something is let go. Mr. Ashby goes back to Derbyshire at the New Year, and writes; Harriet keeps the letters in her workbox, and does not yet know what she will answer.",
    dark: "The assembly ends, the rooms empty, and Mr. Ashby's carriage is at the door before the fiddlers have packed their cases. Harriet is told the news of his engagement at breakfast, and says that she wishes them joy.",
  },
  signature: null,
  length: "short",
  canon: "keep",
};

// --- the medium plan ---------------------------------------------------------------------------------------------------------

const chapters: { place: string; time: string; present: string[]; beats: string[] }[] = [
  { place: "The Lodge parlour, breakfast", time: "A Monday in November, a grey morning", present: ["charlotte"], beats: ["Mrs. Long reads out the list of neighbours expected at Netherfield.", "Charlotte calls early with news of a stranger in the lane."] },
  { place: "The Meryton circulating library", time: "Wednesday, late morning", present: ["ashby", "denny"], beats: ["Harriet finds Mr. Ashby choosing a book he does not read.", "Captain Denny comes in out of the rain with an opinion of him."] },
  { place: "Netherfield, the long gallery", time: "Friday evening, before the dinner", present: ["ashby", "charlotte"], beats: ["The company is shown the house, and Mr. Ashby falls behind to look at the portraits."] },
  { place: "The road to Oakham Mount", time: "Sunday, after church", present: ["ashby", "denny"], beats: ["The walkers divide at the stile; Captain Denny takes the longer path and talks the whole way."] },
  { place: "Lucas Lodge, the card table", time: "Tuesday evening", present: ["charlotte", "denny", "fenwick"], beats: ["Mr. Fenwick makes a fourth and wins with a quiet exactness that is remarked on later."] },
  { place: "Purvis Lodge, the back stair", time: "Thursday, near dusk", present: ["fenwick", "ashby"], beats: ["A letter arrives for Mrs. Long, and is carried upstairs unread by the person who most wants to read it."] },
  { place: "The Netherfield ball", time: "Saturday night, from the first set", present: ["ashby", "denny", "fenwick", "charlotte"], beats: ["The first set is danced; the second is not."] },
  { place: "The shrubbery behind Netherfield", time: "The same night, by lanternlight", present: ["ashby", "charlotte"], beats: ["The air outside is cold; there are voices at the corner that stop when she turns it."] },
  { place: "Purvis Lodge, Harriet's room", time: "Sunday, a sleepless dawn", present: ["charlotte", "ashby"], beats: ["A note is brought up with the hot water, and left unopened for an hour."] },
  { place: "The Meryton assembly rooms, the end of the night", time: "Twelfth Night, near midnight", present: ["ashby", "fenwick", "charlotte"], beats: ["The candles go out along the wall one at a time."] },
];

const hooks = [
  "Charlotte says the stranger crossed the lane to avoid being introduced.",
  "Captain Denny says he knows all there is to know of the gentleman, and will tell it at the ball.",
  "A servant lowers his voice when Mr. Ashby's name is spoken in the hall.",
  "The stile is empty when she comes back to it.",
  "Mr. Fenwick folds his hands over a ledger and asks, pleasantly, how long Mr. Ashby means to stay.",
  "She can hear Mr. Fenwick's voice from the landing, and Mr. Ashby's, answering low.",
  "The second set is called, and Mr. Ashby is no longer in the room.",
  "Someone is calling her name from the dark end of the walk.",
  "The note is in a hand she knows, and is two lines long.",
  null,
];

const mediumActs: StoryPlan["acts"] = chapters.map((c, i) => ({
  number: i + 1,
  place: c.place,
  time: c.time,
  present: c.present,
  beats: c.beats,
  mustNot: i < 9 ? ["Do not say what binds Mr. Ashby to anyone, or what he truly feels."] : [],
  hook: hooks[i],
}));

/** What each chapter's two actions are: an open deed that warms things and a guarded course that cools them. */
const rows: { deed: [string, string, string]; course: [string, string, string, string?] }[] = [
  { deed: ["greet-stranger", "Harriet crosses the lane to greet the stranger", "He raises his hat, hesitates, and gives his name."], course: ["avoid-lane", "Take the long way round by the church", "The church path is quiet, and she is not as pleased about it as she expected."] },
  { deed: ["share-book", "Harriet recommends him the book she liked best", "He takes it with both hands, as if it might be taken back."], course: ["listen-denny", "Stay by the window and hear what Captain Denny has to say", "Captain Denny has a great deal to say, and says it twice.", "Mr. Ashby is not asked to join in, and does not offer"] },
  { deed: ["ask-portrait", "Harriet asks him whose portrait he is looking at", "He names a brother, and the room is quiet for a moment after."], course: ["join-dinner", "Go in to dinner with the Netherfield party", "The table is long and the talk is of horses."] },
  { deed: ["wait-stile", "Harriet waits for him at the stile", "He comes up the path slowly, and does not pretend to be surprised."], course: ["follow-denny", "Follow Captain Denny on the longer path", "Captain Denny talks of dances, and of Mr. Ashby, and of dances.", "Mr. Ashby sees them go together and says nothing to either"] },
  { deed: ["watch-fenwick", "Harriet watches Mr. Fenwick's hands while he deals", "The attorney deals as he does everything, to the exact edge of the rules."], course: ["partner-denny", "Cut in as Captain Denny's partner", "They lose handsomely and Captain Denny is delighted."] },
  { deed: ["carry-letter", "Harriet carries her mother's letter up herself", "She reads the direction and does not break the seal, and is surprised at the effort."], course: ["listen-landing", "Stay on the landing and listen", "The voices drop whenever a board creaks, and she does not learn what she hoped."] },
  { deed: ["take-second-set", "Harriet takes the second set with Mr. Ashby", "He dances well and says so with his feet."], course: ["sit-out", "Sit out the second set with Charlotte", "Charlotte says nothing at all, with great kindness."] },
  { deed: ["follow-voices", "Harriet follows the voices round the corner", "Mr. Ashby is there, with his back to a wall and his hat in his hand."], course: ["turn-back", "Turn back into the lit rooms", "The ball goes on behind her, bright and a little loud."] },
];

/** Where a guarded course opens the next chapter, for the chapters whose course goes somewhere else. */
const COURSE_PLACES: (string | null)[] = [null, null, "The Netherfield dining-room", null, null, "The Purvis Lodge landing", null, null];

const warm = (c: number) =>
  c % 2 === 1
    ? [standing("ashby", "protagonist", "trust", "trusts")]
    : [standing("ashby", "protagonist", "affection", "fond"), standing("protagonist", "ashby", "affection", "fond")];
const cool = (c: number) => (c % 2 === 1 ? [standing("ashby", "protagonist", "trust", "unsure")] : [standing("ashby", "protagonist", "affection", "indifferent"), standing("protagonist", "ashby", "affection", "indifferent")]);

const mediumActions: StoryPlan["actions"] = [
  ...rows.flatMap((row, i) => {
    const c = i + 1;
    const proof = ["attorneys-door", "last-dance", "lane-and-dog", "locked-drawer"][i];
    const misread = ["denny-hint", undefined, "borrowed-lady"][i];
    return [
      mk({ key: row.deed[0], after: c, kind: "deed", label: row.deed[1], effects: { reveals: proof ? [proof] : [], flags: [], cost: null, standings: warm(c) }, outcome: row.deed[2] }),
      mk({
        key: row.course[0],
        after: c,
        kind: "course",
        label: row.course[1],
        place: COURSE_PLACES[i],
        effects: { reveals: misread ? [misread] : [], flags: [], cost: row.course[3] ?? null, standings: cool(c) },
        outcome: row.course[2],
      }),
    ];
  }),
  mk({
    key: "say-it-all",
    after: 9,
    kind: "deed",
    label: "Harriet tells Mr. Ashby plainly what she feels",
    effects: {
      reveals: [],
      flags: [],
      cost: null,
      standings: [standing("ashby", "protagonist", "affection", "fond"), standing("ashby", "protagonist", "trust", "trusts"), standing("protagonist", "ashby", "affection", "loves")],
    },
    outcome: "She says it between the last candle and the door, and he does not pause before he answers.",
  }),
  mk({
    key: "hold-back",
    after: 9,
    kind: "deed",
    label: "Harriet answers him guardedly, and waits",
    effects: { reveals: [], flags: [], cost: null, standings: [standing("ashby", "protagonist", "trust", "unsure")] },
    outcome: "Her answer is civil and careful, and he takes it with a small bow.",
  }),
  mk({
    key: "go-home",
    after: 9,
    kind: "course",
    label: "Leave before the last dance",
    place: "The road home from Meryton, in the dark",
    effects: { reveals: [], flags: [], cost: "Meryton talks of her leaving", standings: [standing("protagonist", "ashby", "affection", "indifferent"), standing("ashby", "protagonist", "affection", "indifferent")] },
    outcome: "Charlotte hands her her pelisse and asks nothing.",
  }),
];

export const ROMANCE_MEDIUM: StoryPlan = {
  ...ROMANCE_SHORT,
  title: "The Season at Netherfield",
  hook: "A stranger who crosses the lane to avoid an attorney, ten chapters, and a ball in the middle.",
  question: "Will Harriet Long and Mr. Ashby end up together before Twelfth Night?",
  stakes: "By Twelfth Night Harriet's mother will have chosen for her, and Mr. Ashby will have left Hertfordshire.",
  blurb:
    "Hertfordshire, the winter the Netherfield rooms were let. Harriet Long has watched five seasons come and go from the Lodge window, and the stranger who crosses the lane to avoid being introduced is the first to make her look twice. Captain Denny knows everything about him, and says so. Mr. Fenwick knows more, and says nothing. Between a ball and a Twelfth Night assembly, Harriet must decide what she will risk saying first.",
  threads: [
    {
      ...ROMANCE_SHORT.threads[0],
      question: "Will Harriet Long and Mr. Ashby end up together before Twelfth Night?",
      reveals: [
        ...ROMANCE_SHORT.threads[0].reveals,
        { key: "locked-drawer", text: "Mr. Ashby's valet mentions that his master keeps a drawer locked that he has never once been seen to open.", meaning: "The drawer holds the old debt's papers, which Ashby cannot bring himself to burn or to answer.", pointsTo: "the-obstacle" },
        { key: "borrowed-lady", text: "A lady in a Derbyshire hand writes to Netherfield, and Mr. Ashby answers by return of post.", meaning: "She is Fenwick's niece, who has been told nothing, and the letters are courtesy and not courtship.", pointsTo: "the-misreading" },
      ],
      proofNeeded: 3,
      resolvesIn: 10,
    },
  ],
  acts: mediumActs,
  parts: [
    { title: "A Stranger in the Lane", from: 1, to: 3, purpose: "Harriet meets Mr. Ashby, and he is easier to be silent with than anyone." },
    { title: "The Longer Path", from: 4, to: 6, purpose: "Captain Denny talks and Mr. Fenwick listens; what Harriet hears begins to point two ways." },
    { title: "The Ball", from: 7, to: 8, purpose: "The ball turns the story: someone leaves the floor and someone follows." },
    { title: "Twelfth Night", from: 9, to: 10, purpose: "What was held back has to be said or left unsaid." },
  ],
  actions: mediumActions,
  length: "medium",
};

// --- the world they are planned in ----------------------------------------------------------------------------------------------

/** The Pride and Prejudice world as the planner reads it, from hand-written sheets: no database, no book text. */
export function romanceWorld(): WorldMaterial {
  return {
    id: "eval-austen",
    name: "Pride and Prejudice",
    rating: "everyone",
    profile: [
      { field: "period", text: "Regency Hertfordshire, 1811 to 1813: assembly rooms, morning calls, carriages, the militia quartered at Meryton." },
      { field: "setting", text: "Country neighbourhoods where an income, an entail or a first impression decides a family's year; marriage is the plot of everyone's life." },
    ],
    voice: [],
    characters: [
      { name: "Elizabeth Bennet", description: "The second Bennet daughter, quick and observant, who trusts her own judgement of people more than she should." },
      { name: "Jane Bennet", description: "The eldest Bennet daughter, gentle and slow to think ill of anyone." },
      { name: "Charlotte Lucas", description: "Elizabeth's friend, plain-spoken and practical, twenty-seven, with few prospects." },
      { name: "Captain Denny", description: "An officer of the militia quartered at Meryton, lively and a great dancer." },
      { name: "Lydia Bennet", description: "The youngest Bennet daughter, fifteen, headstrong and fond of officers." },
      { name: "Mr. Charles Bingley", description: "A wealthy, good-natured gentleman who has taken Netherfield." },
      { name: "Mr. William Collins", description: "A clergyman, the Bennets' cousin, long-winded and eager to please." },
    ],
    places: [
      { name: "Meryton", description: "The market town with the assembly rooms, the circulating library and the militia's lodgings." },
      { name: "Netherfield", description: "The large house let to Mr. Bingley, with a long gallery and a ballroom." },
      { name: "Oakham Mount", description: "A hill walk above Meryton, a favourite morning's exercise." },
    ],
  };
}

/** The same world's characters as casting reads them: ages, and what the book gives of them. */
export function romanceCasting(): CastingMaterial {
  const person = (name: string, age: "adult" | "minor" | "unknown", mentions: number, description: string) => ({
    name,
    description,
    mentions,
    age,
    dead: false,
    summary: description,
    traits: "",
    wants: "",
    fears: "",
    speech: "",
    hasSecret: false,
    tensions: [],
  });
  return {
    candidates: [
      person("Elizabeth Bennet", "adult", 90, "The second Bennet daughter."),
      person("Jane Bennet", "adult", 60, "The eldest Bennet daughter."),
      person("Charlotte Lucas", "adult", 30, "Elizabeth's friend."),
      person("Captain Denny", "adult", 12, "An officer of the militia."),
      person("Lydia Bennet", "minor", 40, "The youngest Bennet daughter, fifteen."),
      person("Mr. Charles Bingley", "adult", 50, "A good-natured gentleman."),
      person("Mr. William Collins", "adult", 25, "A clergyman."),
      person("Georgiana Darcy", "unknown", 8, "Mr. Darcy's sister; the book gives no age."),
    ],
    bonds: [],
    allNames: [],
  };
}
