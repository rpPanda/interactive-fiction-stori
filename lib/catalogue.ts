// Synthetic catalogue. Every title, cover and passage here is a design sample,
// not output from a built world. Replace with real worlds when they exist.
import { GENRE_BANDS } from "../src/packs/genres.generated";
import { storyArtSrc } from "./story-art";

export type Genre = "mystery" | "romance" | "adventure";
export type Tone = "light" | "wry" | "tense" | "dark";
export type Length = "short" | "medium" | "novel";
export type Canon = "keep" | "depart" | "after";
export type WorldId = "holmes" | "austen";
export type Batch = "tonight" | "commissioned";

export type CastMember = { name: string; part: string; invented?: boolean };

export type Title = {
  slug: string;
  batch: Batch;
  title: string;
  hook: string;
  genre: Genre;
  thread?: Genre;
  world: WorldId;
  cover: {
    src: string | null; // null: the picture failed and the type-only cover shows
    alt: string;
    unoptimized?: boolean; // a picture the image optimizer cannot fetch: it needs the visitor's cookies
  };
  question: string;
  stakes: string;
  blurb: string;
  seat: string; // who the reader plays
  cast: CastMember[];
  length: Length;
  rating: string;
  defaults: { tone: Tone; canon: Canon };
  suggestion: { name: string; background: string; want: string; flaw: string };
  opening: { chapterTitle: string; paragraph: string }; // {name} is the reader's name
  // A title the story engine plans and writes for the reader, in this built world (by its name in the world builder).
  // Its question, cast and opening above describe the kind of story, not a fixed one.
  live?: true;
};

/** A genre's name as its pack gives it; adventure has no pack yet. */
const genreLabel = (id: Genre, fallback: string) => GENRE_BANDS.find((g) => g.id === id)?.label ?? fallback;

export const GENRES: Record<Genre, { label: string }> = {
  mystery: { label: genreLabel("mystery", "Mystery") },
  romance: { label: genreLabel("romance", "Romance") },
  adventure: { label: "Adventure" },
};

/** A genre id as the page prints it: one a genre pack declares, else the mystery (a record kept by an older build, or a link that names none). */
export const knownGenre = (id: string | undefined | null): Genre => (GENRE_BANDS.some((g) => g.id === id) ? (id as Genre) : "mystery");

/** The genres a world offers its readers, in the plural ("Mysteries, Romances"): the ids it allows (src/story/genres.ts), or every built genre pack when none are given. */
export function genresOffered(allowed?: readonly string[]): string {
  return GENRE_BANDS.filter((g) => !allowed || allowed.includes(g.id))
    .map((g) => g.plural)
    .join(", ");
}

export const WORLDS: Record<WorldId, { name: string; source: string }> = {
  holmes: {
    name: "Sherlock Holmes’s London",
    source: "after The Adventures of Sherlock Holmes (1892)",
  },
  austen: {
    name: "Pride and Prejudice",
    source: "after Jane Austen’s novel (1813)",
  },
};

export const TONES: Tone[] = ["light", "wry", "tense", "dark"];

export const LENGTHS: Record<Length, { label: string; chapters: number }> = {
  short: { label: "Short story", chapters: 3 },
  medium: { label: "Medium", chapters: 10 },
  novel: { label: "Novel", chapters: 20 },
};

export const CANON: Record<Canon, string> = {
  keep: "Keeps to the books",
  depart: "May depart from the books",
  after: "Begins after the books end",
};

export const TONIGHT = { date: "Tuesday 8 December" };

const titles: Title[] = [
  {
    slug: "lamplighters-ledger",
    batch: "tonight",
    title: "The Lamplighter’s Ledger",
    hook: "Every lamp on Brook Street went out at once, except the one outside a dead man’s door.",
    genre: "mystery",
    thread: "romance",
    world: "holmes",
    cover: {
      src: storyArtSrc("lamplighters-ledger.webp"),
      alt: "A foggy Victorian street at night. Every gas lamp is dark except one, burning outside a black door.",
    },
    question: "Who put out the lamps on Brook Street, and why was one left burning?",
    stakes:
      "Lestrade has already chosen his culprit: the old lamplighter who taught you the trade. He hangs on Monday unless you can prove otherwise.",
    blurb:
      "London, the winter of 1888. You keep the lamps of Mayfair for the gas company, and you know every one by its flicker. When a banker is found dead behind the only lit door on Brook Street, your ledger of lamps becomes evidence. Mr. Holmes wants to read it. So does someone who would rather it burned, and the clerk at the gas office keeps finding reasons to walk you home.",
    seat: "a lamplighter in Mayfair",
    cast: [
      { name: "Sherlock Holmes", part: "consulting detective" },
      { name: "Dr. John Watson", part: "his friend and chronicler" },
      { name: "Inspector Lestrade", part: "Scotland Yard, and already certain" },
      { name: "Abel Pryor", part: "clerk at the gas office", invented: true },
    ],
    length: "short",
    rating: "12+: a death, menace, no gore",
    defaults: { tone: "tense", canon: "depart" },
    suggestion: {
      name: "Nell Garrity",
      background: "raised over a chandler’s shop in Shepherd Market",
      want: "a lamp round of her own, and a licence to prove it",
      flaw: "never lets a debt go, or a slight",
    },
    opening: {
      chapterTitle: "The Unlit Street",
      paragraph:
        "The fog came up from the river at four, as it had every evening that week, and by five {name} had lit forty-one lamps between Grosvenor Square and Davies Street. The forty-second would not take. The mantle was whole and the cock turned freely; it simply would not burn, and neither, when {name} looked down the length of Brook Street, would any of the others.",
    },
  },
  {
    slug: "winter-engagement",
    batch: "tonight",
    title: "A Winter Engagement",
    hook: "Three proposals before Lady Day, and your mother has already chosen which one you will accept.",
    genre: "romance",
    world: "austen",
    cover: {
      src: storyArtSrc("winter-engagement.webp"),
      alt: "Cut-paper silhouettes of two people in Regency dress facing each other on a snowy garden path, a country house behind them.",
    },
    question: "Will you marry for safety, or wait for someone who actually sees you?",
    stakes:
      "Your father’s estate is entailed away from the family. If you refuse every offer, your sisters lose their home along with you.",
    blurb:
      "Hertfordshire, the winter after the Netherfield ball. You are the Bennets’ neighbour and Charlotte Lucas’s dearest friend, and your family’s fortunes rest on a good match by spring. A clergyman with prospects, a captain with none, and a gentleman who insulted you at the Meryton assembly all seem to have intentions. Elizabeth Bennet thinks you should refuse all three. Your mother has made a list.",
    seat: "the eldest daughter of a neighbouring house",
    cast: [
      { name: "Elizabeth Bennet", part: "your ally, and your frankest critic" },
      { name: "Charlotte Lucas", part: "your friend, and practical" },
      { name: "Mr. William Collins", part: "a clergyman with prospects" },
      { name: "Captain Denny", part: "an officer of the militia" },
      { name: "Mr. Edmund Ashby", part: "a gentleman from Derbyshire", invented: true },
    ],
    length: "medium",
    rating: "All ages: courtship, no violence",
    defaults: { tone: "wry", canon: "keep" },
    suggestion: {
      name: "Harriet Long",
      background: "the eldest of five, at Purvis Lodge",
      want: "a house of her own choosing",
      flaw: "decides what people mean before they finish speaking",
    },
    opening: {
      chapterTitle: "A List in My Mother’s Hand",
      paragraph:
        "It was generally agreed in Meryton that {name} would marry well, and it was agreed most warmly by those who had never been asked. The list lay on the breakfast table beside the toast, written in a hand that crossed its t’s like a magistrate, and the first name on it had been underlined twice.",
    },
  },
  {
    slug: "below-wapping",
    batch: "tonight",
    title: "Below Wapping",
    hook: "A map in a drowned sailor’s boot, and four tides before the river takes it.",
    genre: "adventure",
    world: "holmes",
    cover: {
      src: storyArtSrc("below-wapping.webp"),
      alt: "A small rowing boat slides under the timber piles of a Thames wharf at dawn, warehouses and cranes above.",
    },
    question: "Can you reach what the map marks before the men who drowned its owner?",
    stakes:
      "The chart is turning to pulp, the Thames police think you killed him, and the men who sank his boat are already on the river.",
    blurb:
      "You pull a drowned sailor from the Thames at Wapping Old Stairs and keep the one thing he was holding: a waterlogged chart of the river’s underside, its sewers and tunnels, and a cellar marked with a cross. Dr. Watson thinks it is a hoax. Mr. Holmes is out of town. You have four tides, a borrowed skiff, and a waterman who owes you money.",
    seat: "a mudlark who works the Wapping foreshore",
    cast: [
      { name: "Dr. John Watson", part: "reluctant company" },
      { name: "Sherlock Holmes", part: "away, by telegram only" },
      { name: "Inspector Bradstreet", part: "of the Thames division" },
      { name: "Annie Fenn", part: "a waterman who owes you money", invented: true },
    ],
    length: "short",
    rating: "12+: peril, a drowning",
    defaults: { tone: "tense", canon: "depart" },
    suggestion: {
      name: "Tom Ashdown",
      background: "born on a coal barge, raised on the foreshore",
      want: "enough money to leave the river for good",
      flaw: "trusts anyone who buys him supper",
    },
    opening: {
      chapterTitle: "Wapping Old Stairs",
      paragraph:
        "The tide had turned an hour before dawn, and it left the sailor on the third step as neatly as a parcel. {name} saw the boot first, then the hand, then the oilskin packet the hand would not give up, and by the time the bell rang at the police station on the river the packet was dry inside {name}’s coat.",
    },
  },
  {
    slug: "peaks-in-december",
    batch: "commissioned",
    title: "The Peaks in December",
    hook: "Lydia has run, the snow is coming, and you are the only one in the house who can ride.",
    genre: "adventure",
    world: "austen",
    cover: {
      src: storyArtSrc("peaks-in-december.webp"),
      alt: "Cut-paper silhouette of a rider on a high moorland road in winter, dark rock edges above and a lit window far below.",
    },
    question: "Can you bring Lydia back before the snow shuts the road north?",
    stakes:
      "If it goes wrong, the scandal reaches every Bennet sister, and the moor does not forgive a wrong turn.",
    blurb:
      "Lydia Wickham has slipped away from Pemberley’s Christmas party, and the stable boy says she took the north road. Snow is coming in hard over the gritstone edges. Mr. Darcy is in London and Mr. Bingley cannot ride in a straight line. You can, and you have one night to bring her back before anyone notices she is gone.",
    seat: "a guest at Pemberley who rides better than anyone there",
    cast: [
      { name: "Lydia Wickham", part: "gone north" },
      { name: "Elizabeth Darcy", part: "mistress of Pemberley" },
      { name: "Mr. Charles Bingley", part: "willing, and no horseman" },
      { name: "Joseph Brough", part: "the stable boy", invented: true },
    ],
    length: "short",
    rating: "All ages: peril",
    defaults: { tone: "light", canon: "after" },
    suggestion: {
      name: "Kitty Marsh",
      background: "a curate’s daughter from Lambton",
      want: "to be thought useful, once",
      flaw: "rides first and asks afterwards",
    },
    opening: {
      chapterTitle: "The North Road",
      paragraph:
        "The snow began before the soup was cleared, and by the time anyone thought to count the young ladies, {name} was already in the stable yard with a lantern, asking Joseph Brough which of the horses could see in the dark.",
    },
  },
  {
    slug: "a-room-in-baker-street",
    batch: "commissioned",
    title: "A Room in Baker Street",
    hook: "The tenant across the landing keeps the gas up all night, and leaves notes under your door.",
    genre: "romance",
    world: "holmes",
    cover: {
      src: storyArtSrc("a-room-in-baker-street.webp"),
      alt: "A lit first-floor bay window on a London street at dusk, one figure standing in it, snow falling past a gas lamp.",
    },
    question: "Will the two of you say what you feel before the winter lease runs out?",
    stakes:
      "Your lease ends at Easter, and the only way to stay in London is a position you would have to keep from him.",
    blurb:
      "Mrs. Hudson has let her second-floor back room to you for the winter. Across the landing lives a ship’s surgeon on leave who plays the same three bars of a waltz at two in the morning. Downstairs, two gentlemen keep the most irregular hours in London. By Christmas you are leaving notes under each other’s doors. By February, someone else is reading them.",
    seat: "a typist lodging at 221 Baker Street",
    cast: [
      { name: "Mrs. Hudson", part: "your landlady" },
      { name: "Dr. Thomas Ferrier", part: "a ship’s surgeon on leave", invented: true },
      { name: "Dr. John Watson", part: "downstairs, and curious" },
      { name: "Sherlock Holmes", part: "downstairs, and more curious" },
    ],
    length: "medium",
    rating: "12+: romance, nothing explicit",
    defaults: { tone: "wry", canon: "depart" },
    suggestion: {
      name: "Edith Lane",
      background: "a typist from a Sheffield ironmonger’s family",
      want: "a life in London that pays its own rent",
      flaw: "answers kindness with a joke",
    },
    opening: {
      chapterTitle: "The Second Floor Back",
      paragraph:
        "Mrs. Hudson showed {name} the room as though apologising for it: the narrow bed, the window onto the yards, the gas bracket that hissed. Across the landing a door stood an inch open, and through it came three bars of a waltz, played carefully, and then played again.",
    },
  },
  {
    slug: "netherfield-inventory",
    batch: "commissioned",
    title: "The Netherfield Inventory",
    hook: "Netherfield is let again, and the new tenant has counted the silver twice.",
    genre: "mystery",
    world: "austen",
    cover: {
      src: null,
      alt: "Type-only cover: the question “Who emptied the strongroom?” set large on ink.",
    },
    question: "Who emptied the strongroom on the night of the Christmas ball?",
    stakes:
      "Mr. Bingley’s tenancy, and Jane Bennet’s good name with it, hang on finding the thief before Twelfth Night.",
    blurb:
      "On the night of the Netherfield Christmas ball the strongroom key went missing for an hour. By morning the silver was gone and Jane Bennet’s shawl lay by the strongroom door. You were the only one awake, and you know at least four people lied about where they were at midnight. You have until Twelfth Night to name the one who matters.",
    seat: "the housekeeper’s niece at Netherfield",
    cast: [
      { name: "Jane Bennet", part: "under suspicion" },
      { name: "Mr. Charles Bingley", part: "the tenant" },
      { name: "Caroline Bingley", part: "his sister, with opinions" },
      { name: "Mrs. Nicholls", part: "housekeeper, and your aunt" },
      { name: "Mr. Fenwick", part: "the new butler", invented: true },
    ],
    length: "novel",
    rating: "All ages: a theft",
    defaults: { tone: "wry", canon: "keep" },
    suggestion: {
      name: "Susan Nicholls",
      background: "in service since she was twelve",
      want: "a place of her own as housekeeper",
      flaw: "notices everything and says too much of it",
    },
    opening: {
      chapterTitle: "Twelve Spoons Short",
      paragraph:
        "There had been forty-eight spoons in the plate cupboard at six o’clock, because {name} had counted them, and there were thirty-six at seven the next morning, because {name} counted them again.",
    },
  },
  {
    slug: "a-case-of-your-own",
    batch: "commissioned",
    title: "A Case of Your Own",
    hook: "A mystery in Sherlock Holmes’s London, planned for you and written as you read.",
    genre: "mystery",
    world: "holmes",
    cover: {
      src: null,
      alt: "Type-only cover: the question “Who did it, and why?” set large on ink.",
    },
    question: "Who did it, and why? A different wrong each time, decided before the first page.",
    stakes: "Your place, your name, and someone else’s. Every way through is a whole story and the truth always comes out; what it costs is for the chapters to show.",
    blurb:
      "This title is not a sample. A story plan is chosen for you from those made ahead for this world: a wrong, a culprit, a false suspect and the clues between them, fixed before you read. Then each chapter is written for you while you read the one before, and your two choices decide how it ends.",
    seat: "a Londoner drawn into a case",
    cast: [
      { name: "Sherlock Holmes", part: "a consulting detective, perhaps" },
      { name: "The rest", part: "decided by the plan", invented: true },
    ],
    length: "short",
    rating: "12+: crime and menace, nothing graphic",
    defaults: { tone: "tense", canon: "keep" },
    suggestion: {
      name: "Hester Dunn",
      background: "a law-writer at a Chancery Lane stationer’s",
      want: "to keep her place and her good name",
      flaw: "lies well when cornered",
    },
    opening: {
      chapterTitle: "Being planned",
      paragraph: "{name}’s story is planned and being written. Its first chapter will be set here as it is written.",
    },
    live: true,
  },
];

export const typeCoverLine: Record<string, string> = {
  "netherfield-inventory": "Who emptied the strongroom?",
  "a-case-of-your-own": "Who did it, and why?",
};

export function allTitles() {
  return titles;
}

export function tonightsTitles() {
  return titles.filter((t) => t.batch === "tonight");
}

export function commissionedTitles() {
  return titles.filter((t) => t.batch === "commissioned");
}

export function getTitle(slug: string) {
  return titles.find((t) => t.slug === slug) ?? null;
}

export function genreLine(t: Pick<Title, "genre" | "thread">) {
  const main = GENRES[t.genre].label;
  return t.thread ? `${main}, with a ${t.thread} thread` : main;
}

export function extentLine(length: Length) {
  const l = LENGTHS[length];
  return `${l.label} · about ${l.chapters} chapters`;
}

export function formatNumber(n: number) {
  return `No. ${String(n).padStart(4, "0")}`;
}

// The reader in progress shown by the sample states. Synthetic.
export const SAMPLE_IN_PROGRESS = {
  slug: "winter-engagement",
  number: 412,
  chapter: 1,
};
