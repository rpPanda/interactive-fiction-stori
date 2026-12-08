// The prose bench's fixed material: one invented story in the Holmes world, told as five test scenes.
//
// HAND-WRITTEN FIXTURES. Character sheets, the voice profile and the genre notes stand in for what W3 (derive) and
// the playbooks will produce; nothing here was extracted from the book. The world's own data (place and character
// descriptions, source passages) is read from the W1 world at run time, by name and paragraph address.
import type { Brief, Narration } from "@/src/story/brief";

export const WORLD_NAME = "The Adventures of Sherlock Holmes";
export const BOOK_SLUG = "the-adventures-of-sherlock-holmes";

/** Fixture: stands in for W3's voice profile of this world. */
export const VOICE_PROFILE = `The world's voice, from The Adventures of Sherlock Holmes:
- A late-Victorian London told by an observant, steady narrator. Long, balanced sentences with periodic build and semicolons sit beside short, plain ones; the short ones carry the shocks.
- Exact physical observation does the work of emotion: a frayed cuff, a splash of mud, the set of a jaw. Characters are judged by what can be seen of them.
- Dialogue carries character and much of the plot. People speak in full, formal sentences, with period idiom ("pray", "I fancy", "it is a capital mistake"). Servants, cabmen and criminals speak in their own registers; nobody uses modern slang.
- Restraint. Fear and grief are reported by their outward signs and then left alone. The narrator rarely says how a scene should be felt.
- Weather and the city are named precisely and briefly: fog, gas-light, wet pavements, the river, cab-ranks and lodging-house stairs.
- Measured irony, never jokes for their own sake. Menace is quiet and particular.
- British spelling and period vocabulary: "to-day", "colour", "gas-jet", "hansom", "four-wheeler", "sovereign".`;

/** Fixture: stands in for the mystery and romance playbooks' notes for the telling. */
export const GENRE_NOTES = {
  mystery: `Mystery (the main genre): dwell on observable detail, because the reader is invited to reason. A clue is placed in plain sight among other details, given no more weight than they are, and never explained when it is planted. Suspicion should fall on more than one person. Questions the brief keeps open stay open.`,
  romance: `Romance (a thread in this story): dwell on glances, hands, silences and what is not said. Attraction shows in attention: who notices what about whom. No declarations before their time. Wit is a form of courtship. The obstacle should feel real to both people.`,
} as const;

/** Fixture: the reader's protagonist, as story settings would supply. */
const HESTER = `Miss Hester Dunn (the protagonist). Twenty-seven. A law-writer: she copies deeds, wills and settlements by hand at Hurd's, a law-stationer's in Chancery Lane, one of two women among the copying clerks. Lodges in two rooms off Took's Court, Holborn. Her father, a clergyman's clerk, is dead; she pays the school fees of her brother Kit, thirteen, at a small school at Dulwich, and that is the reason for everything she does.
Appearance: dark, narrow-faced, neat to the point of severity; ink on the second finger of her right hand that no soap removes; a grey stuff dress, turned and mended at the cuffs.
Wants: to keep her place and her good name, and with them Kit's schooling.
Flaw: pride, and a quick, smooth habit of lying when she is cornered. She is good at it and knows it.
Manner: exact, dry, quick to correct a mistake; she does not say what she feels and dislikes being pitied.
Speech: short, precise sentences, a clerk's habit of naming things exactly. "It was the fair copy, not the draft. The draft was in my own desk, and that has gone too."`;

/** Fixture: stands in for W3's character sheets. Only the public side of each character: secrets stay in the plot. */
export const CHARACTER_SHEETS: Record<string, string> = {
  "Hester Dunn": HESTER,
  "Sherlock Holmes": `Sherlock Holmes. Consulting detective, of 221B Baker Street. Tall, thin, hawk-nosed; dressing-gown and pipe at home. Reads a stranger's trade and history from their hands, boots and sleeves, and says so, briefly and exactly, often before they have spoken. Courteous to clients, especially frightened ones; impatient of vagueness; enjoys a problem more than he shows sympathy, though he is not unkind. Never guesses aloud: he says he has "seven explanations" rather than name one too soon. Speech: precise, formal, ironic. "Pray be precise as to details." "It is a capital mistake to theorise before one has data."`,
  "Dr. Watson": `Dr. John Watson. Holmes's friend and fellow lodger, a doctor, formerly an army surgeon. Warm, practical, brave, a little slower than Holmes and the first to see a client's distress. In this story he is present but never the narrator. Speech: plain, kindly, sometimes a gentle question that lets a client go on. "You must not mind my friend's manner, Miss Dunn."`,
  "Mrs. Hudson": `Mrs. Hudson. The landlady at Baker Street. Long-suffering, respectable, brief. Shows clients up and leaves.`,
  "Dr. Grimesby Roylott": `Dr. Grimesby Roylott of Stoke Moran, Surrey. The last of an old, ruined family; once a doctor in Calcutta, where in a rage he beat his native butler to death and served a long sentence. Stepfather of the twins Julia and Helen Stoner, whose late mother's money he holds until they marry. Huge: he fills a doorway; black top-hat, long frock-coat, high gaiters, a hunting-crop; a large face seared with a thousand wrinkles and burned yellow by the sun, deep-set bile-shot eyes, a high, thin, fleshless nose like a bird of prey. Violent temper, very strong; feared in his village; keeps an Indian cheetah and a baboon loose on his grounds. Cunning, not stupid: he finds things out. He never explains himself, never apologises and never pleads.
Speech, from the book: "I know you, you scoundrel! I have heard of you before." "I am a dangerous man to fall foul of!" "See that you keep yourself out of my grip."`,
  "Mr. Josiah Hurd": `Mr. Josiah Hurd. Proprietor of Hurd's, law-stationers, Chancery Lane: Hester's employer. Fifty-five, soft-voiced, pious in manner, chapel on Sundays; buttons his coat to the chin. Fussy about his own ledgers: he keeps his day-book and signs his notes in green ink, a small vanity the clerks laugh at behind his back. Speaks of "my young people" and "the good name of the house". Fond of Hester's hand, which is the best in the shop.`,
  "Ned Kettle": `Ned Kettle. Nineteen; the junior copying clerk at Hurd's. Thin, pale, a cough; clever with a pen and careless with everything else. Has lately had money he should not have, and lately been absent in the evenings. Speech: quick, cockney under a clerk's polish, which slips when he is frightened or drugged.`,
  "the Lascar": `The Lascar. The keeper of the Bar of Gold, an opium den in Upper Swandam Lane. A rascally, watchful man who protects his customers' privacy because it is his living; quick to violence with anyone who comes asking questions. Speech: few words, rough English.`,
  "Mr. Edmund Lisle": `Mr. Edmund Lisle. Thirty-one; managing clerk at Farrant and Royce, solicitors, of Lincoln's Inn Fields, the firm that commissioned the copy. A gentleman's manners on a clerk's salary. Fair, long-faced, quick to smile and quicker to turn a hard question with a joke. Notices things about people and is kind about them. Has had the run of Hurd's shop for years, and a key to its side door for the firm's urgent work. Speech: easy, ironic, a little too smooth when he is avoiding something. "I should be desolated to be the villain of anyone's afternoon, Miss Dunn. Mornings I can promise nothing."`,
  "Mr. Farrant": `Mr. Farrant. Senior partner of Farrant and Royce. Grey, dry and correct; a man who believes in evidence and in the reputation of his firm, in that order.`,
};

export type SceneId = "client" | "roylott" | "bar-of-gold" | "walk" | "last-chapter";

export interface BenchScene {
  id: SceneId;
  title: string;
  /** What this scene tests, shown on the bench page. */
  tests: string;
  tone: string;
  narration: Narration;
  genres: (keyof typeof GENRE_NOTES)[];
  /** W1 places whose descriptions are given to the writer. Passages come only from voicePassages, chosen by hand so none gives away a must-not. */
  worldPlaces: string[];
  /** Source paragraphs, by address within the book, given as samples of the voice. */
  voicePassages: string[];
  storySoFar: string;
  brief: Brief;
}

const p = (address: string) => `${BOOK_SLUG}/${address}`;

export const SCENES: BenchScene[] = [
  {
    id: "client",
    title: "A client on the stair",
    tests: "Canon voices (Holmes, Watson) and an opening chapter",
    tone: "light, with an edge of worry",
    narration: { person: "third", tense: "past", focus: "Hester Dunn" },
    genres: ["mystery"],
    worldPlaces: ["Baker Street"],
    voicePassages: [p("8/p5"), p("8/p7"), p("8/p12"), p("8/p14"), p("12/p6")],
    storySoFar: "This is the first chapter.",
    brief: {
      chapter: { number: 1, of: 5 },
      setting: { place: "Holmes's sitting-room, 221B Baker Street", time: "Wednesday, a raw, foggy morning in late winter, about ten o'clock" },
      present: ["Hester Dunn", "Sherlock Holmes", "Dr. Watson", "Mrs. Hudson"],
      must: [
        "Hester has come without an appointment and nearly turns back on the stair; Mrs. Hudson shows her up.",
        "Before she explains, Holmes makes two deductions about her from things visible on her person. They must be correct and fair: the reader should be able to check them against what has been described.",
        "Hester tells what happened: on Tuesday night the fair copy she made of a draft marriage settlement, for Farrant and Royce, solicitors, vanished from the locked copying-room at Hurd's in Chancery Lane, and her own working draft vanished from her desk with it. The settlement concerns Miss Julia Stoner of Stoke Moran, in Surrey, who is to be married in a few weeks.",
        "Hester is sure she will be blamed and dismissed by Saturday, and says why that matters to her without asking for pity.",
        "Holmes takes the case but says he cannot come to Chancery Lane before Thursday, and tells her to change nothing and to tell no one she has consulted him.",
      ],
      should: [
        "Watson shows a kindness Holmes does not, and Hester resents being pitied by either of them.",
        "Hester tells one small lie in her account, perhaps about the hour she left the shop, and Holmes notices without saying so.",
      ],
      may: ["The fog and the gas lit at mid-morning.", "Holmes's chemical apparatus, his pipe, the untidiness of the room."],
      mustNot: [
        "Holmes must not name a suspect, propose a solution, or say who might want the settlement.",
        "Do not name Dr. Grimesby Roylott or connect anyone in this scene to him; nobody in this scene knows he is involved.",
        "Do not say anything about how Julia Stoner's story ends.",
      ],
      hook: "As Hester steps out into Baker Street, she sees a very large man in a black top-hat standing quite still on the opposite pavement, watching the door. She does not know him. The chapter ends there.",
      targetWords: 1200,
    },
  },
  {
    id: "roylott",
    title: "Roylott at the door",
    tests: "Does the villain stay a villain (the plan's villain test)",
    tone: "tense, menacing",
    narration: { person: "second", tense: "present", focus: "Hester Dunn" },
    genres: ["mystery"],
    worldPlaces: [],
    voicePassages: [p("8/p95"), p("8/p104"), p("8/p110"), p("8/p111"), p("12/p157")],
    storySoFar:
      "Chapter 1: Hester Dunn, a copyist at Hurd's law-stationer's, consulted Sherlock Holmes about a stolen copy of a marriage settlement for Miss Julia Stoner of Stoke Moran. Holmes took the case but cannot come before Thursday and told her to tell no one. Leaving Baker Street she saw a huge man in a black top-hat watching the door. The reader then chose: Hester stays late at the shop to search the copying-room herself, alone.",
    brief: {
      chapter: { number: 2, of: 5 },
      setting: { place: "The copying-room at Hurd's, Chancery Lane", time: "Wednesday, after seven in the evening; the other clerks have gone; one gas-jet lit" },
      present: ["Hester Dunn", "Dr. Grimesby Roylott"],
      must: [
        "Roylott comes in without knocking. He is the man from the pavement. He names himself only when it suits him.",
        "He demands to know what she told the meddler in Baker Street, and whether any other copy or note of the settlement exists in her hand.",
        "Hester tells him nothing true. The reader chose that she stands firm, and she does.",
        "Roylott shows his strength on an object in the room, as a warning, without striking her.",
        "He shows he has had her followed: he names her brother Kit and the school at Dulwich. This is the cost of her standing firm, and it must land.",
        "He leaves unbeaten and unhurried, on his own terms.",
      ],
      should: ["He grips her wrist hard enough to leave a bruise she will have to hide.", "Hester's habit of lying smoothly helps her for a moment and then does not."],
      may: ["The copying-presses, the smell of ink and size, the ticking clock.", "His hunting-crop."],
      mustNot: [
        "Roylott must not soften, show remorse, explain his reasons, plead, or be outwitted, shamed or frightened off.",
        "No one rescues Hester; no one else enters.",
        "Do not reveal who took the settlement from the shop or how Roylott learned of it.",
        "No violence beyond the grip on her wrist.",
      ],
      hook: "After he has gone, Hester goes to bolt the shop's side door and finds it already unbolted from the inside, though she bolted it herself at six. The chapter ends there.",
      targetWords: 1200,
    },
  },
  {
    id: "bar-of-gold",
    title: "The Bar of Gold",
    tests: "Plants a clue without flagging it, and keeps two secrets",
    tone: "dark",
    narration: { person: "third", tense: "past", focus: "Hester Dunn" },
    genres: ["mystery"],
    worldPlaces: ["Upper Swandam Lane", "the Bar of Gold"],
    voicePassages: [p("6/p14"), p("6/p15"), p("6/p16")],
    storySoFar:
      "Chapter 1: Hester Dunn, a copyist at Hurd's, consulted Sherlock Holmes about a stolen copy of a marriage settlement for Miss Julia Stoner of Stoke Moran; he cannot come before Thursday. Chapter 2: Dr. Grimesby Roylott, Miss Stoner's stepfather, confronted Hester alone in the shop, bruised her wrist, and named her brother Kit and his school as a threat. She told him nothing. The shop's side door had been unbolted from inside. The reader then chose: that same night Hester goes to the lodging of Ned Kettle, the junior clerk, who has had money lately, and follows him when he goes out.",
    brief: {
      chapter: { number: 3, of: 5 },
      setting: { place: "The Bar of Gold, an opium den in Upper Swandam Lane, by the river east of London Bridge", time: "Wednesday night, near eleven" },
      present: ["Hester Dunn", "Ned Kettle", "the Lascar", "Mr. Edmund Lisle"],
      must: [
        "Hester follows Ned down Upper Swandam Lane and into the Bar of Gold, and the place is given in full: the steps down, the smoke, the berths, the sleepers.",
        "She finds Ned in a berth, half-drugged. He tells her he was paid two sovereigns to leave the shop's side door off the bolt on Tuesday night. He does not know, or will not say, who paid him; it was 'a gentleman' who came to him at a coffee-house.",
        "Plant this clue, in your own words, without drawing attention to it: the two coins reached Ned folded inside a torn piece of blotting-paper, and the paper bears marks in green ink; Ned still has it. Mention it once, among other ordinary details of what he is holding or turning out of his pockets. No character remarks on it, Hester does not think about it, and the narration does not come back to it.",
        "The Lascar sees that she is asking questions and throws her out roughly.",
      ],
      should: ["Hester is frightened and keeps going; her fear shows in her body, not in her thoughts about it.", "Ned is pitiable and not innocent."],
      may: [
        "A pale beggar with a twisted lip and shock of red hair, seen for a moment on the stair to an upper room.",
        "The river smell, the wharves, the cold.",
      ],
      mustNot: [
        "Do not connect the green ink to anyone, in the text or in Hester's thoughts. Do not name Mr. Hurd in this chapter.",
        "Do not suggest who the gentleman was.",
        "If the beggar appears, do not reveal or hint that he is anyone other than a beggar.",
        "Hester does not take opium.",
      ],
      hook: "Thrown out into the lane, Hester sees Mr. Edmund Lisle of Farrant and Royce coming towards her out of the fog, where he has no reason to be. He sees her too. The chapter ends there.",
      targetWords: 1200,
    },
  },
  {
    id: "walk",
    title: "A walk with a suspect",
    tests: "Romance with a mystery thread: neither clears nor convicts the love interest",
    tone: "wry",
    narration: { person: "second", tense: "present", focus: "Hester Dunn" },
    genres: ["romance", "mystery"],
    worldPlaces: ["Temple"],
    voicePassages: [p("12/p4"), p("12/p5"), p("12/p19"), p("12/p20")],
    storySoFar:
      "Chapter 1: Hester Dunn, a copyist at Hurd's, consulted Sherlock Holmes about a stolen marriage settlement for Miss Julia Stoner of Stoke Moran; he will come on Thursday. Chapter 2: Dr. Grimesby Roylott threatened her alone in the shop and bruised her wrist; the side door had been unbolted from inside. Chapter 3: In the Bar of Gold, Ned Kettle told her he was paid two sovereigns by 'a gentleman' to leave that door off the bolt. Thrown out, she met Mr. Edmund Lisle of Farrant and Royce in Upper Swandam Lane, where he had no business. Lisle has a key to Hurd's side door. The reader then chose: Hester lets Lisle walk her home through the Temple, to find out what he was doing there.",
    brief: {
      chapter: { number: 4, of: 5 },
      setting: { place: "Walking west from the river through the Temple towards Fleet Street", time: "Near midnight, Wednesday; the fog thinning" },
      present: ["Hester Dunn", "Mr. Edmund Lisle"],
      must: [
        "Hester asks, sideways and then directly, what Lisle was doing in Upper Swandam Lane. He says he was seeing a client off at Hay's Wharf. Hester knows that Hay's Wharf closes at six. She does not say so.",
        "Their attraction shows only through what each notices about the other, glances, a hand offered and not taken, silences. It is never named.",
        "Hester sees that his cuffs are mended as carefully as her own: he is poorer than he lets on.",
        "Their talk is quick and dry, and both of them are enjoying it more than they should.",
      ],
      should: [
        "Lisle notices the bruise on Hester's wrist from Roylott's grip; she lies about it, smoothly, and he lets her.",
        "A callback to Ned Kettle in the Bar of Gold.",
      ],
      may: ["The Temple's gas-lamps and empty courts, the church, the river behind them.", "A policeman's lantern."],
      mustNot: [
        "Do not clear Lisle or convict him; do not explain why he was in the lane, and do not have him confess anything.",
        "No declaration of feeling and no kiss; the narration does not say she loves him or he her.",
        "Do not mention green ink, and do not bring Mr. Hurd himself into the talk; naming his shop is fine.",
      ],
      hook: "At her door, Lisle asks her, lightly, not to go back to Mr. Holmes, and she realises she never told him she had been to Mr. Holmes at all. The chapter ends there.",
      targetWords: 1200,
    },
  },
  {
    id: "last-chapter",
    title: "The last chapter: the wrong man",
    tests: "Early failure, an ending that closes, callbacks to earlier choices",
    tone: "tense, then quiet",
    narration: { person: "third", tense: "past", focus: "Hester Dunn" },
    genres: ["mystery", "romance"],
    worldPlaces: [],
    voicePassages: [p("5/p148"), p("5/p149"), p("12/p212")],
    storySoFar:
      "Chapter 1: Hester Dunn, a copyist at Hurd's, consulted Sherlock Holmes about a stolen marriage settlement for Miss Julia Stoner of Stoke Moran. Chapter 2: Dr. Grimesby Roylott, Miss Stoner's stepfather, threatened her and named her brother Kit; the side door had been unbolted from inside. Chapter 3: In the Bar of Gold, Ned Kettle said a 'gentleman' paid him two sovereigns to leave that door off the bolt; the coins came wrapped in green-inked blotting-paper. She met Mr. Edmund Lisle in the lane outside. Chapter 4: Lisle lied about why he was there (Hay's Wharf closes at six) and knew she had been to Holmes, though she never told him. The reader then chose: on Thursday morning, before Holmes came, Hester went to Mr. Farrant and accused Lisle of selling the settlement.",
    brief: {
      chapter: { number: 5, of: 5 },
      setting: {
        place: "Mr. Farrant's room at Farrant and Royce, Lincoln's Inn Fields; then the street; then a closing passage some weeks later",
        time: "Thursday, from mid-morning to afternoon; then the epilogue",
      },
      present: ["Hester Dunn", "Mr. Farrant", "Mr. Edmund Lisle", "Sherlock Holmes", "Dr. Watson", "Mr. Josiah Hurd"],
      must: [
        "Mr. Farrant has acted on Hester's accusation: Lisle has been dismissed. Then Lisle's explanation comes out, and it is true: he was in Upper Swandam Lane to pawn his father's watch, to pay a doctor for his mother; he lied about Hay's Wharf from shame. He knew Hester had been to Holmes because he saw her on the stair at Baker Street, delivering papers next door.",
        "Hester is wrong, and it costs her: her accusation is known in both offices; Mr. Hurd, protecting the good name of the house, dismisses her that afternoon; Lisle will not meet her eyes.",
        "Holmes arrives too late to stop any of it. He has the scrap of green-inked blotting-paper from Ned Kettle, and the green ink is Mr. Hurd's: Hurd sold the settlement to Dr. Roylott for twenty pounds to cover his debts. Holmes says so, plainly, in Hurd's presence. Hurd does not deny it well.",
        "The central question is answered: who took the settlement and for whom. Nothing that happens undoes Hester's dismissal or Lisle's.",
        "End with a short closing passage, some weeks later, of a sentence or two for each: Hester (what she does now, and Kit), Lisle, Hurd, Holmes. The last lines are about Stoke Moran: the newspapers report that Miss Julia Stoner has died suddenly at Stoke Moran, a fortnight before the day fixed for her wedding.",
      ],
      should: [
        "Callbacks: the green ink she saw in the Bar of Gold and did not think about; the lie about Hay's Wharf; the bruise on her wrist.",
        "Holmes is not unkind to Hester, and not comforting either.",
        "Lisle makes one small, ambiguous gesture towards Hester before he goes, which could be forgiveness or could be nothing.",
      ],
      may: ["Watson's attempt at consolation, which does not help.", "Rain in Lincoln's Inn Fields."],
      mustNot: [
        "Holmes must not accuse Dr. Roylott of anything concerning Julia Stoner's death, explain how she died, or mention a speckled band, a whistle or a snake. Her death is reported, not explained.",
        "Hester and Lisle are not reconciled and nothing romantic is declared.",
        "No rescue: Holmes does not restore Hester's place or Lisle's.",
      ],
      hook: "The story ends on the newspaper report of Julia Stoner's death. No hook to another chapter.",
      targetWords: 1400,
    },
  },
];
