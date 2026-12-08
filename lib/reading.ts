// Synthetic sample chapters. No model wrote these and no world was built for them; they
// show the shape a chapter takes on the reading page. {name} is the reader's full name,
// {first} the first word of it.

import type { WorldId } from "./catalogue";

export type Beat = {
  id: string;
  text: string;
  place?: string; // the first beat set in a place carries its plate
  learns?: string; // a line for the journal's "What you know"
  meets?: string[]; // cast names, as the catalogue writes them
};

export type Choice = {
  id: string;
  label: string;
  risk: string;
  told: string; // the choice, once made, as one line of the story
  beats: Beat[];
  next: string; // the next chapter's title
  nextOpening?: string; // the next chapter's first paragraph, where a sample has one
};

export type Place = {
  name: string;
  subject: string; // what a plate of this place shows, after the world's art direction
  plate?: { src: string; alt: string; width: number; height: number };
};

export type Chapter = {
  slug: string;
  number: number;
  title: string;
  places: Record<string, Place>;
  beats: Beat[];
  choices: Choice[];
  epilogue: { won: Beat[]; lost: Beat[] };
};

export const PLACES: Record<WorldId, Record<string, Place>> = {
  holmes: {
    "brook-street": {
      name: "Brook Street, Mayfair",
      subject: "A narrow Victorian Mayfair street at dusk in thick fog, a row of iron gas lamps receding along the railings, every lamp dark except one at the far end that burns white outside a black-painted door standing slightly ajar. A lamplighter's ladder leans on the nearest post. No people.",
      plate: {
        src: "/plates/brook-street.webp",
        alt: "A foggy Mayfair street of railings and iron lamp posts, all dark but one far off outside an open door. A lamplighter’s ladder leans on the nearest post.",
        width: 1536,
        height: 1024,
      },
    },
    "baker-street": {
      name: "221B Baker Street",
      subject: "A Georgian London terrace at night in fog, a first-floor bay window lit from inside, a street door held half open on a chain, wet pavement and area railings in front. No readable numbers or signs.",
      plate: {
        src: "/plates/baker-street.webp",
        alt: "A lit bay window in a London terrace at night, the street door beside it open on its chain, rain on the pavement.",
        width: 1536,
        height: 1024,
      },
    },
    "hanway-street": {
      name: "Hanway Street",
      subject: "A narrow Fitzrovia side street at night, a public house with its blinds drawn and a thin line of light at the edge of one blind.",
    },
  },
  austen: {
    "purvis-lodge": {
      name: "The breakfast room, Purvis Lodge",
      subject: "The inside of a plain Regency breakfast room on a frosty morning, a tall sash window with bare winter trees beyond, a round table with a teapot, a toast rack and a folded letter, two empty chairs. No people.",
      plate: {
        src: "/plates/purvis-lodge.webp",
        alt: "Cut-paper silhouette of a breakfast table by a tall window, a teapot, a toast rack and a folded letter between two empty chairs, frost and bare trees outside.",
        width: 1536,
        height: 1024,
      },
    },
    meryton: {
      name: "Meryton",
      subject: "A small English market-town street in winter, a coaching inn with a hanging sign shaped as a blank oval, bow-fronted shop windows, two militia officers in silhouette and a lady in a bonnet and pelisse crossing the muddy road.",
      plate: {
        src: "/plates/meryton.webp",
        alt: "Cut-paper silhouette of a snowy market-town street: two officers talking, a lady in a bonnet crossing the muddy road, a carriage at the inn.",
        width: 1536,
        height: 1024,
      },
    },
  },
};

const chapters: Chapter[] = [
  {
    slug: "lamplighters-ledger",
    number: 1,
    title: "The Unlit Street",
    places: PLACES.holmes,
    beats: [
      {
        id: "l1",
        text: "The fog came up from the river at four, as it had every evening that week, and by five {name} had lit forty-one lamps between Grosvenor Square and Davies Street. The forty-second would not take. The mantle was whole and the cock turned freely; it simply would not burn, and neither, when {first} looked down the length of Brook Street, would any of the others.",
      },
      {
        id: "l2",
        place: "brook-street",
        text: "Brook Street lay in the fog like a ledger with a page torn out. Eleven lamps, and every one of them cold. Only at the far end, by the railings of number 39, did a light still burn: steady, white, and brighter than the company’s gas had ever given. The door beneath it was painted black and stood an inch ajar.",
        learns: "Every lamp on Brook Street is out except the one outside number 39.",
      },
      {
        id: "l3",
        text: "A constable came out of the fog at a trot, saw the light, and stopped as if he had walked into a wall. “You’re the lamp,” he said, which was what the constables called anyone with a pole. “Then you’ll know. Who lit that one?” Nobody had. It was not on the round. Number 39 had been dark since Michaelmas, when the family went abroad and the knocker came off.",
        learns: "Number 39 has been shut up since Michaelmas. Its lamp is not on anyone’s round.",
      },
      {
        id: "l4",
        text: "Inside, someone had laid a fire and not lit it. A gentleman in evening dress sat in the hall chair with his hat on his knee, as though waiting to be announced, and he had been dead, the constable whispered, for some hours. On the tiles at his feet lay a page torn from a lamplighter’s ledger: street numbers and times in a careful hand that {first} knew at once. Old Jem Hardy’s, who had taught {first} the trade.",
        learns: "A ledger page in Jem Hardy’s hand lay at the dead man’s feet.",
      },
      {
        id: "l5",
        text: "Lestrade arrived at half past six with two men and an umbrella, read the page once, and put it in his pocket. “Hardy’s round,” he said. “Hardy’s hand. Hardy’s key to the regulator, I shouldn’t wonder.” He did not ask {first} anything. He had the look of a man who has finished a sum and does not want it checked.",
        meets: ["Inspector Lestrade"],
      },
      {
        id: "l6",
        text: "The page was wrong, though, and {first} had seen why before Lestrade folded it. Hardy crossed his sevens like a Frenchman, and had done since the Crimea. The sevens on that page were plain. Somebody had copied his columns well, and his hand nearly, and had not known what anyone on the round could have told them.",
        learns: "The page is a copy. Hardy crosses his sevens; these are plain.",
      },
      {
        id: "l7",
        text: "Across the street a young man in a gas-company coat stood under a dead lamp with his collar up, watching the door of number 39 as if it owed him money. Abel Pryor, from the office in Horseferry Road, who signed the rounds book every Friday and found some reason, most Fridays, to walk {first} as far as the corner. He had no business in Mayfair tonight.",
        meets: ["Abel Pryor"],
        learns: "Abel Pryor from the gas office is on Brook Street tonight, and should not be.",
      },
      {
        id: "l8",
        text: "Lestrade’s men were bringing a lamp from the cab. In a minute the hall would be full of light and policemen, the plain sevens would be in a pocket on their way to Scotland Yard, and Jem Hardy would be fetched from his bed in Lambeth before breakfast. {first} had a key to every regulator in the street, a ledger in one coat pocket, and perhaps a minute.",
      },
    ],
    choices: [
      {
        id: "tell",
        label: "Tell Lestrade about the sevens, here, in front of his men.",
        risk: "He may listen. He may also wonder how you know so much about Hardy’s hand.",
        told: "{first} told Lestrade about the sevens, in front of his men.",
        next: "A Name in a Notebook",
        nextOpening:
          "Jem Hardy was taken from his bed in Lambeth at a quarter to six, in his nightshirt and one boot, and {first} heard of it from the milkman before the fog had lifted. By eight there was a constable on the corner of the street where {first} lodged, studying a lamp post with great attention, and by nine he had been joined by a second.",
        beats: [
          {
            id: "lt1",
            text: "Lestrade heard it out with his hands behind his back, which was how he listened to things he meant to forget. Then he took the page from his pocket and looked at the sevens for a long time. “And how,” he said, “does a lamp on the Mayfair round come to know so much about how a man’s hand might be copied?”",
          },
          {
            id: "lt2",
            text: "Nobody answered him. The constable found something interesting in the fanlight. By the time the cab took the body away, Lestrade had written {first}’s name in his notebook under Jem Hardy’s, with a line between them that might have been a dash, or might have been a join.",
            learns: "Lestrade has written your name under Hardy’s.",
          },
        ],
      },
      {
        id: "follow",
        label: "Say nothing, and follow Abel Pryor when he leaves.",
        risk: "You keep what you know, and lose the page. Lestrade will have Hardy by morning.",
        told: "{first} said nothing, and went after Abel Pryor into the fog.",
        next: "Hanway Street",
        beats: [
          {
            id: "lf1",
            place: "hanway-street",
            text: "Pryor left at a quarter past seven by way of the mews, and did not look back once, which was what people did when they very much wanted to. He walked fast to Oxford Street and then slowly, as if he had remembered he had nowhere to be, as far as a public house in Hanway Street with its blinds drawn.",
          },
          {
            id: "lf2",
            text: "Through the gap at the edge of a blind, {first} saw him sit down across from a man in a good grey coat and lay on the table between them a book bound in the gas company’s green cloth. It was a rounds book. Every Friday {first} signed it. Tonight it had a page missing.",
            learns: "Pryor has the rounds book, and it has a page missing.",
          },
        ],
      },
      {
        id: "holmes",
        label: "Go to Baker Street tonight, with your own ledger.",
        risk: "Mr. Holmes may refuse you, and leaving before you are dismissed looks like running.",
        told: "{first} left Brook Street for Baker Street, with the ledger buttoned inside a coat.",
        next: "Plain Sevens",
        beats: [
          {
            id: "lh1",
            place: "baker-street",
            text: "The landlady at 221B held the door on the chain and said that Mr. Holmes was not receiving. Then a voice from the stair said that Mr. Holmes was receiving anyone who had walked from Mayfair in this fog without a lantern, since that person plainly had something more urgent than a lantern on their mind.",
            meets: ["Sherlock Holmes"],
          },
          {
            id: "lh2",
            text: "He read the ledger standing, by the gas, turning the pages faster than anyone could read them. At Brook Street he stopped. “Your sevens are plain,” he said. “So were the ones on that page, I imagine. Watson, my coat. And find our guest something dry; we are going back.”",
            meets: ["Dr. John Watson"],
            learns: "Your own sevens are plain, like the forger’s.",
          },
        ],
      },
    ],
    epilogue: {
      won: [
        {
          id: "lw1",
          text: "Jem Hardy came home to Lambeth on the Monday he was meant to hang, and asked for his pole back before he asked for his dinner. The company gave him the Brook Street round, out of embarrassment, and he lit number 39 every night that winter, though nobody lived there any longer and nobody asked him to.",
        },
        {
          id: "lw2",
          text: "{first} kept the ledger. Abel Pryor kept finding reasons to walk as far as the corner, and in March, at the corner, he stopped finding reasons and simply walked on beside {first}, as far as Lambeth, which was not on the way to anywhere.",
        },
      ],
      lost: [
        {
          id: "ll1",
          text: "They hanged Jem Hardy at Newgate on the Monday, in a cold rain, with a crossed seven on the charge sheet that nobody but {first} had ever looked at twice. The page went into a box at Scotland Yard, and the box went onto a shelf.",
        },
        {
          id: "ll2",
          text: "The lamp outside number 39 was taken down in the spring. {first} still keeps the Brook Street round, and lights the other eleven, and at the far end of the street, every evening, stops for a moment by the railings where there is now no light at all.",
        },
      ],
    },
  },
  {
    slug: "winter-engagement",
    number: 1,
    title: "A List in My Mother’s Hand",
    places: PLACES.austen,
    beats: [
      {
        id: "w1",
        text: "It was generally agreed in Meryton that {name} would marry well, and it was agreed most warmly by those who had never been asked. The list lay on the breakfast table beside the toast, written in a hand that crossed its t’s like a magistrate, and the first name on it had been underlined twice.",
      },
      {
        id: "w2",
        place: "purvis-lodge",
        text: "The breakfast room faced north, which {first}’s mother held to be healthful, and it was the coldest room in Hertfordshire, which nobody disputed. Three names stood on the list. The first was Mr. William Collins: a living in Kent, a patroness with a title, and, as the margin noted, a claim on the Longbourn entail.",
        learns: "Mr. Collins heads your mother’s list.",
      },
      {
        id: "w3",
        text: "The second was Captain Denny, of the militia, who had good teeth and a way of standing by the pianoforte as though it might need defending. The third had been written in, struck through, and written in again more firmly: Mr. Ashby, Derbyshire. Nobody at Purvis Lodge had met Mr. Ashby. They had only heard his income.",
        learns: "Mr. Ashby is on the list on the strength of his income alone.",
      },
      {
        id: "w4",
        text: "“He insulted you at the assembly,” said Charlotte Lucas, who had walked over through the frost to hear everything, “which is the most attention any gentleman from Derbyshire has paid anyone in Meryton this year.” She read the list, and handed it back. “Mr. Collins proposed to Lizzy on Wednesday.”",
        meets: ["Charlotte Lucas"],
      },
      {
        id: "w5",
        text: "It was not a secret, it seemed, but it was not yet a fact either: Lizzy had refused him, and Mrs. Bennet had not. A man refused on Wednesday, Charlotte observed, buttering toast that was not hers, was generally a man in want of a second opinion by Saturday. She did not look up when she said it.",
        learns: "Elizabeth refused Mr. Collins on Wednesday. Charlotte expects him to ask again elsewhere.",
      },
      {
        id: "w6",
        text: "Elizabeth herself arrived at eleven, with mud to the ankle and an opinion to match. She thought all three were dreadful and said so, and then, being fair, allowed that Captain Denny was dreadful in an agreeable way. “Refuse them,” she said. “Refuse every one, and wait for a man who listens to the end of your sentences.”",
        meets: ["Elizabeth Bennet"],
      },
      {
        id: "w7",
        text: "It was easy advice from a house where the entail was still somebody else’s worry. At Purvis Lodge it was everyone’s. The estate would go to a cousin in Bath the day {first}’s father died, and the cousin had already written, at Michaelmas, to ask after the timber.",
        learns: "The estate is entailed on a cousin in Bath, who has asked after the timber.",
      },
      {
        id: "w8",
        text: "At noon a note came in Mr. Collins’s own hand. He begged the honour of a private quarter of an hour that afternoon, at three, and the servant who brought it was waiting in the hall for an answer. Charlotte read it over {first}’s shoulder and said nothing at all, which, from Charlotte, was a speech.",
      },
    ],
    choices: [
      {
        id: "receive",
        label: "Receive Mr. Collins at three, and hear him out.",
        risk: "Charlotte will know you listened, and his quarters of an hour run long.",
        told: "{first} sent word that Mr. Collins would be received at three.",
        next: "A Quarter of an Hour",
        nextOpening:
          "Mr. Collins’s first reason was the example of his patroness, and it took eleven minutes. His second was his own happiness, which he dealt with more briefly, as a man touches on a subject he does not consider his strongest. It was during the third, which concerned the entail, that {first} saw Charlotte Lucas walk past the window for the second time, very slowly, without looking in.",
        beats: [
          {
            id: "wr1",
            text: "Charlotte stayed through luncheon and talked about bonnets, which she had never been known to do. At half past two she remembered an errand in Lucas Lodge, and at the door she pressed {first}’s hand with more feeling than the errand seemed to call for.",
          },
          {
            id: "wr2",
            text: "Mr. Collins arrived at five minutes to three, so as not to be late, and sat down so as not to presume, and then stood up again because he had forgotten the first of his reasons. There were, he explained, four.",
            meets: ["Mr. William Collins"],
            learns: "Mr. Collins has four reasons, and has started on the first.",
          },
        ],
      },
      {
        id: "decline",
        label: "Decline the call, and tell Charlotte why.",
        risk: "Your mother will hear of it by dinner, and the list has two names left.",
        told: "{first} declined Mr. Collins, and told Charlotte the reason.",
        next: "Two Names Left",
        beats: [
          {
            id: "wd1",
            text: "The reason took some time to give, and Charlotte heard all of it with her hands folded and her eyes on the frost. “You are quite right,” she said at the end, “for you.” It was the most she said on the subject, then or afterwards.",
            learns: "Charlotte agreed you were right, for you.",
          },
          {
            id: "wd2",
            text: "{first}’s mother heard of it before the soup. She did not speak of it during dinner, and she did not speak of it after, and at breakfast the list lay beside the toast again, with the first name ruled through and the second underlined three times.",
          },
        ],
      },
      {
        id: "meryton",
        label: "Walk to Meryton, where Mr. Ashby is staying at the inn.",
        risk: "A lady who seeks out a gentleman is talked of, and he insulted you once.",
        told: "{first} put on a bonnet and walked to Meryton, where Mr. Ashby was said to be staying.",
        next: "The Inn at Meryton",
        beats: [
          {
            id: "wm1",
            place: "meryton",
            text: "Meryton was full of officers and mud, and the inn was full of both. Mr. Ashby was not in the coffee room, nor at the bookseller’s across the way, and {first} had begun to feel the walk in one shoe when a voice behind said, with no preamble at all, “You were right about the music.”",
            meets: ["Mr. Edmund Ashby"],
          },
          {
            id: "wm2",
            text: "It took a moment to remember what had been said about the music, at the assembly, over a shoulder, to Charlotte. It had not been kind. He had evidently been turning it over for a fortnight. “The pianoforte was a quarter-tone flat,” he said, “and I was rude because nobody else had noticed. I came to say so.”",
            learns: "Mr. Ashby came to Meryton to apologise.",
          },
        ],
      },
    ],
    epilogue: {
      won: [
        {
          id: "ww1",
          text: "{first} was married at Longbourn church in April, in a pelisse that had been altered twice, to a man who listened to the end of sentences and sometimes past it. {first}’s mother wept through the service and said afterwards she had always known.",
        },
        {
          id: "ww2",
          text: "Charlotte stood up at the wedding, as Mrs. Collins, and was the only person present who could say with perfect honesty that the list had worked out for everyone on it.",
        },
      ],
      lost: [
        {
          id: "wl1",
          text: "Lady Day came and went. Every name on the list was married by midsummer, and none of them to {first}. The cousin from Bath came to look at the timber in June, and was kind about it, which was worse.",
        },
        {
          id: "wl2",
          text: "The cottage in Ware had a garden and a view of the river and no room at all for a pianoforte. {first} wrote to Elizabeth every week, and Elizabeth wrote back that refusing all three had been very brave. It had not felt brave. It had felt like Tuesday.",
        },
      ],
    },
  },
];

export function getChapter(slug: string) {
  return chapters.find((c) => c.slug === slug) ?? null;
}

export function sampleSlugs() {
  return chapters.map((c) => c.slug);
}

export const NUMBER_WORDS = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
];

export function numberWord(n: number) {
  return NUMBER_WORDS[n] ?? String(n);
}

/** {name} is the reader's full name, {first} the first word of it. */
export function fill(text: string, name: string) {
  return text.replaceAll("{name}", name).replaceAll("{first}", name.split(/\s+/)[0] || name);
}
