// Synthetic sample stories. No model wrote these and no world was built for them; they
// show the shape a story takes on the reading page, from chapter one to the bound
// edition. {name} is the reader's full name, {first} the first word of it.

import type { WorldId } from "./catalogue";
import type { SampleChoice, SampleStory } from "./story";

export type Place = {
  name: string;
  subject: string; // what a plate of this place shows, after the world's art direction
  plate?: { src: string; alt: string; width: number; height: number };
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
      plate: {
        src: "/plates/hanway-street.webp",
        alt: "A narrow street at night in fog, a public house on the corner with its blinds drawn and a thin line of light at the edge of one.",
        width: 1536,
        height: 1024,
      },
    },
    "horseferry-road": {
      name: "The gas company’s office, Horseferry Road",
      subject: "A Victorian gasworks office at night seen from its yard, coke carts and a chained gate, one sash window in the brick office wall, the black bulk of a gasholder behind.",
      plate: {
        src: "/plates/horseferry-road.webp",
        alt: "A gasworks yard at night: a brick office with one lit window, coke carts behind a chained gate, a gasholder looming in the fog.",
        width: 1536,
        height: 1024,
      },
    },
    "mount-street": {
      name: "Mount Street, Mayfair",
      subject: "A wide Mayfair street of tall red-brick houses at night with every gas lamp out, fog lying in the road, one lantern carried up out of an area by an unseen figure.",
      plate: {
        src: "/plates/mount-street.webp",
        alt: "A terrace of tall houses at night with every lamp dark and fog lying in the road; one figure climbs the area steps with a lantern.",
        width: 1536,
        height: 1024,
      },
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

/** The choices at the end of chapter two of The Lamplighter's Ledger, whichever way it went. */
const LEDGER_CRUX: SampleChoice[] = [
  {
    id: "yard",
    label: "Take Pryor to Scotland Yard, to swear against Corder.",
    risk: "His word against his master’s, and Lestrade likes his sums finished.",
    told: "{first} took Abel Pryor to Scotland Yard, to say what he had carried and to whom.",
    changed: "Pryor has staked his place at the company on your word.",
    next: "yard",
  },
  {
    id: "office",
    label: "Get into the Horseferry Road office tonight, for the cut page.",
    risk: "A lamp found in the company’s office after dark is a thief, or worse.",
    told: "{first} went to Horseferry Road after dark, for the page Corder had cut.",
    changed: "You are alone in the company’s office, and no one knows you are there.",
    next: "office",
  },
  {
    id: "trap",
    label: "Put out the lamps of Mount Street, and see who comes to look.",
    risk: "It is the very thing Hardy hangs for, and Corder knows who could do it.",
    told: "{first} turned off the Mount Street regulator at nine, and waited in the dark.",
    changed: "Mount Street is dark, and only a lamp on the round could have done it.",
    next: "trap",
  },
];

const ledger: SampleStory = {
  slug: "lamplighters-ledger",
  target: 3,
  start: "unlit",
  people: { "Silas Corder": "district superintendent at the gas company" },
  chapters: {
    unlit: {
      title: "The Unlit Street",
      paragraphs: [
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
          changed: "Lestrade has written your name in his notebook, under Hardy’s.",
          next: "notebook",
        },
        {
          id: "follow",
          label: "Say nothing, and follow Abel Pryor when he leaves.",
          risk: "You keep what you know, and lose the page. Lestrade will have Hardy by morning.",
          told: "{first} said nothing, and went after Abel Pryor into the fog.",
          changed: "Lestrade keeps the forged page, and thinks you saw nothing.",
          next: "hanway",
        },
        {
          id: "holmes",
          label: "Go to Baker Street tonight, with your own ledger.",
          risk: "Mr. Holmes may refuse you, and leaving before you are dismissed looks like running.",
          told: "{first} left Brook Street for Baker Street, with the ledger buttoned inside a coat.",
          changed: "Lestrade has seen you leave before he dismissed you.",
          next: "sevens",
        },
      ],
    },

    notebook: {
      title: "A Name in a Notebook",
      paragraphs: [
        {
          id: "lt1",
          text: "Lestrade heard it out with his hands behind his back, which was how he listened to things he meant to forget. Then he took the page from his pocket and looked at the sevens for a long time. “And how,” he said, “does a lamp on the Mayfair round come to know so much about how a man’s hand might be copied?”",
        },
        {
          id: "lt2",
          text: "Nobody answered him. The constable found something interesting in the fanlight. By the time the cab took the body away, Lestrade had written {first}’s name in his notebook under Jem Hardy’s, with a line between them that might have been a dash, or might have been a join.",
          learns: "Lestrade has written your name under Hardy’s.",
        },
        {
          id: "lt3",
          text: "Jem Hardy was taken from his bed in Lambeth at a quarter to six, in his nightshirt and one boot, and {first} heard of it from the milkman before the fog had lifted. By eight there was a constable on the corner of the street where {first} lodged, studying a lamp post with great attention, and by nine he had been joined by a second.",
        },
        {
          id: "lt4",
          place: "horseferry-road",
          text: "At ten {first} walked to the company’s office in Horseferry Road, with a constable some way behind, and asked to see the Mayfair rounds book, as anyone on the round might. The clerk at the counter said it had gone out. Mr. Corder, the district superintendent, had sent for it on Thursday evening and had not sent it back. At the far desk, Abel Pryor had stopped writing.",
          learns: "Mr. Corder, the district superintendent, has had the Mayfair rounds book since Thursday.",
        },
        {
          id: "lt5",
          text: "Pryor caught up with {first} in the yard, among the coke carts, without his hat. Mr. Corder had asked for the book to be brought to him at a public house in Hanway Street, he said, which was not where the company kept its books, and when it came back this morning a page had been cut from it, close to the binding, with a knife. “I signed it out,” he said. “If anyone asks who had it last, it was me.”",
          learns: "Pryor carried the rounds book to Corder, and it came back with a page cut out.",
        },
        {
          id: "lt6",
          text: "There were two keys to the Brook Street regulator. One hung on Jem Hardy’s ring, which was now in a drawer at Scotland Yard. The other was on the district ring, which Mr. Corder signed out to himself every evening and back every morning, in a hand nobody had thought to look at twice. Hardy would hang on Monday. It was Saturday, and the fog was coming back.",
          learns: "The only other key to the Brook Street regulator is on Mr. Corder’s ring.",
        },
      ],
      choices: LEDGER_CRUX,
    },

    hanway: {
      title: "Hanway Street",
      paragraphs: [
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
        {
          id: "lf3",
          text: "The man in the grey coat turned the pages slowly, as if reading a bill of fare he did not think much of, and stopped where the page was gone. Then he closed the book, put it under his arm, and stood. Pryor half rose and put out a hand for it. The man looked at the hand until Pryor took it back, and went out by the door on the far side of the bar.",
        },
        {
          id: "lf4",
          text: "{first} knew the coat before the face. Mr. Silas Corder, the district superintendent, who signed the Mayfair keys out to himself every evening and back every morning, and had once fined {first} a shilling for a mantle broken by the wind. He had a house in Mount Street. He had no business in Hanway Street either.",
          meets: ["Silas Corder"],
          learns: "The man in the grey coat is Mr. Corder, the superintendent. He has the rounds book now.",
        },
        {
          id: "lf5",
          text: "Pryor came out a minute later and found {first} at the edge of the blind. He did not ask what {first} was doing there, which was either good manners or a bad conscience. Corder had sent for the book at six, he said, to be brought here, and he had brought it, because one did. He had not known about the page until he saw the stub. “You followed me,” he said. “I did.” He considered this. “Good,” he said.",
          learns: "Pryor brought the book because Corder asked. He did not know about the page.",
        },
        {
          id: "lf6",
          text: "Jem Hardy was taken from his bed in Lambeth before it was light. There were two keys to the Brook Street regulator: one on Hardy’s ring, in a drawer at Scotland Yard, and one on the district ring, in Mount Street. Hardy would hang on Monday. It was Saturday, and the fog was coming back.",
          learns: "The only other key to the Brook Street regulator is on Mr. Corder’s ring.",
        },
      ],
      choices: LEDGER_CRUX,
    },

    sevens: {
      title: "Plain Sevens",
      paragraphs: [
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
        {
          id: "lh3",
          text: "Brook Street at midnight belonged to the fog again. The police had gone and taken their lamp with them. Mr. Holmes went straight to the regulator box at the corner, looked at the lock through his glass, and said it had been turned off with its own key, by someone who knew which way it stuck. Then he went down the area steps of number 39 and came up with an iron cylinder in his arms, still cold. “Limelight,” he said. “Our one burning lamp was never gas at all.”",
          learns: "Brook Street was shut off with its own key. The lamp at 39 burned limelight, not gas.",
        },
        {
          id: "lh4",
          text: "He wanted to know who could sign out a regulator key, and {first} told him: the lamp on the round, and the district superintendent, Mr. Silas Corder, whose ring held a key to every street in Mayfair. Watson wrote the name down. Holmes did not need to. “Your forger knew the round and not the man,” he said. “That is an office’s knowledge, not a street’s.”",
          learns: "Only the lamp on the round and Mr. Corder, the superintendent, can sign out that key.",
        },
        {
          id: "lh5",
          text: "“I can prove it,” he went on, “by about Wednesday. The law proposes to hang Mr. Hardy on Monday, and Lestrade will not accept from me before Monday what he would accept from a confession.” He set the cylinder down against the railings. “You know the company, and the company knows you. I suggest you find a quicker way than mine.”",
        },
        {
          id: "lh6",
          text: "Abel Pryor was waiting on the step of {first}’s lodging at six, grey with fog and want of sleep. He had carried the rounds book to Mr. Corder on Thursday night, he said, to a public house in Hanway Street, because he was asked to, and it had come back with a page cut out. He had come to tell someone, and {first} was the someone he had chosen. Hardy would hang on Monday. It was Saturday.",
          learns: "Pryor carried the rounds book to Corder, and it came back with a page cut out.",
        },
      ],
      choices: LEDGER_CRUX,
    },

    yard: {
      title: "Lestrade’s Desk",
      ending: { ifMade: "tell", then: "lost", otherwise: "won" },
      paragraphs: [
        {
          id: "ly1",
          text: "Scotland Yard on a Sunday smelled of wet coats and cold tea. Lestrade saw them in a room with one window, which faced a wall, and heard Pryor out with his pencil still, which was either a bad sign or a very good one.",
        },
        {
          id: "ly2",
          text: "Pryor told it plainly: the message at six, the public house, the man in the grey coat, the page that came back cut. He did not dress it up, and he did not look at {first} while he talked, which was the only kind thing he could do, and he knew it.",
        },
        {
          id: "ly3",
          after: ["tell"],
          text: "When he had done, Lestrade turned back two pages in his notebook and laid it open on the desk, so that {first} could read it upside down. Two names, Hardy’s and {first}’s, and the line between them. “A lamp who knows how Hardy’s hand is forged,” he said, “and now a clerk who knows how the company’s book was cut. You will forgive me if I see one story here, and not two.”",
        },
        {
          id: "ly4",
          after: ["tell"],
          text: "He kept them both until evening, in separate rooms, and asked each the same questions in a different order. By the time he let them go, the fog was down again and the warrant he might have sworn for Mount Street had not been sworn. He did not mean to be unjust. He had simply decided on Friday, and it was Sunday now.",
        },
        {
          id: "ly5",
          unless: ["tell"],
          text: "Lestrade wrote down Corder’s name, and then, after a moment, the name of the public house. “The district ring,” he said. “Signed out every evening?” {first} said it was, and that the book it was signed in sat on the counter at Horseferry Road for anyone to read, if anyone ever did.",
        },
        {
          id: "ly6",
          after: ["holmes"],
          text: "“Mr. Holmes said the same,” said Lestrade sourly, “in a note at seven this morning. He might have mentioned that he’d sent you.”",
        },
        {
          id: "ly7",
          unless: ["tell"],
          place: "mount-street",
          text: "They went to Mount Street at four with two constables and a locksmith who was not needed. Mr. Corder opened his own door, in his slippers, with the district ring in his hand, as if he had been expecting a lamp to come and ask for it. On the ring was a key that was on no list: new-cut, bright at the edges, the Brook Street regulator to the life.",
          meets: ["Silas Corder"],
        },
        {
          id: "ly8",
          unless: ["tell"],
          text: "Lestrade turned it over twice and put it in his pocket with the forged page, where it could keep the page company. He did not apologise to anyone. He did, on the step, offer {first} his umbrella, which from Lestrade was a speech.",
        },
      ],
    },

    office: {
      title: "The Office After Dark",
      ending: "caught",
      paragraphs: [
        {
          id: "lo1",
          place: "horseferry-road",
          text: "The yard gate at Horseferry Road was chained, but the coke shed backed onto the office wall, and the office window had a catch that every lamp on the round had been opening for twenty years to sign the book late. {first} went in at ten, with a dark lantern and no plan beyond the desk at the end.",
        },
        {
          id: "lo2",
          text: "Corder’s desk was locked, and the lock was a cheap one, which said something about what he kept in it. The rounds book lay in the second drawer, in its green cloth, and at the Brook Street page there was a stub a quarter of an inch wide, cut close with a knife. Under the book, folded small, was a draft of the forged page, sevens and all, in a hand that had been practising.",
          learns: "Corder’s desk holds the rounds book and a practice draft of the forged page.",
        },
        {
          id: "lo3",
          text: "{first} had the draft halfway to a pocket when the gas came up. Not a lantern, the gas: someone had turned the office cock from the stair, someone who knew where it was. Mr. Corder stood in the doorway in his grey coat, not hurrying, with a constable from Rochester Row behind him, who looked at {first} and at the open drawer and drew his own conclusion before anyone could draw it for him.",
          meets: ["Silas Corder"],
        },
        {
          id: "lo4",
          text: "“A lamp who breaks into the company’s office the night before Hardy hangs,” Corder said. “I think the Inspector will find that very interesting.” The draft was taken from {first}’s hand and given to him, as the company’s property, and he put it in the stove with his own hand, quite slowly, while the constable looked for the lantern.",
        },
        {
          id: "lo5",
          text: "The cells at Rochester Row had a window too high to see out of. Through it, all Sunday, {first} could hear the lamps being lit along the road at dusk, by somebody else.",
        },
      ],
    },

    trap: {
      title: "Mount Street Goes Dark",
      ending: "won",
      paragraphs: [
        {
          id: "lm1",
          place: "mount-street",
          text: "At nine the Mount Street regulator turned under {first}’s key with the small grinding sigh they all made, and the street went out lamp by lamp from the Park end, the way a sentence ends. In the dark the houses lost their numbers. Somebody’s dog began to complain.",
        },
        {
          id: "lm2",
          after: ["holmes"],
          text: "A four-wheeler stood at the corner of South Audley Street with its blinds down. It had been there since eight. When the last lamp died, a blind moved an inch and was let fall, and {first} understood that Mr. Holmes, who could prove nothing until Wednesday, had decided to watch someone else prove it on Saturday.",
        },
        {
          id: "lm3",
          unless: ["holmes"],
          text: "Abel Pryor had gone for Lestrade at half past eight, with a story about a broken main that was very nearly true. They came at ten past nine, the Inspector, a constable and Pryor, and stood with {first} under the dead lamp opposite Mr. Corder’s door, not talking, while the fog came down to meet them.",
        },
        {
          id: "lm4",
          text: "Corder came out at a quarter past, in his shirt-sleeves and a temper, with a lantern in one hand and the district ring in the other. He did not go to the regulator at the corner, where any lamp would have gone. He went down the area steps of his own house and came up with an iron cylinder, the kind that burns limelight, because a man who has lit one street by other means does not like to stand in the dark.",
          meets: ["Silas Corder"],
        },
        {
          id: "lm5",
          text: "He was turning the valve when he saw who was waiting under the lamp, and stopped, and in the light of his own lantern everyone could see him look down at the ring in his hand, and at the one new key on it, bright at the edges, which opened the Brook Street regulator and was on no list in the company’s office.",
        },
        {
          id: "lm6",
          text: "{first} turned the Mount Street lamps back on at ten, one by one from the Park end, while Mr. Corder was put into a cab.",
        },
      ],
    },
  },
  endings: {
    won: {
      outcome: "won",
      line: "Jem Hardy came home to Lambeth on the Monday he was meant to hang.",
      epilogue: [
        {
          id: "lw1",
          text: "Jem Hardy came home to Lambeth on the Monday he was meant to hang, and asked for his pole back before he asked for his dinner. The company gave him the Brook Street round, out of embarrassment, and he lit number 39 every night that winter, though nobody lived there any longer and nobody asked him to.",
        },
        {
          id: "lw2",
          text: "{first} kept the ledger. Abel Pryor kept finding reasons to walk as far as the corner, and in March, at the corner, he stopped finding reasons and simply walked on beside {first}, as far as Lambeth, which was not on the way to anywhere.",
        },
      ],
    },
    lost: {
      outcome: "lost",
      line: "Jem Hardy was hanged at Newgate on the Monday.",
      epilogue: [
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
    caught: {
      outcome: "lost",
      line: "{first} was caught in the company’s office, and Jem Hardy was hanged on the Monday.",
      epilogue: [
        {
          id: "lc1",
          text: "They hanged Jem Hardy at Newgate on the Monday, while {first} was still at Rochester Row, and nobody thought to say so until the Tuesday, when the company’s solicitor came to explain that it would not prosecute, out of kindness, and that the Mayfair round had been given to another lamp.",
        },
        {
          id: "lc2",
          text: "Mr. Corder was made a director in the spring. Abel Pryor gave his notice the same week, took a place at a gasworks in Leeds, and wrote every month for a year. {first} answered the first letter, and kept the rest.",
        },
      ],
    },
  },
};

const engagement: SampleStory = {
  slug: "winter-engagement",
  target: 3,
  start: "list",
  people: {},
  chapters: {
    list: {
      title: "A List in My Mother’s Hand",
      paragraphs: [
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
          changed: "Charlotte knows you mean to hear Mr. Collins out.",
          next: "quarter",
        },
        {
          id: "decline",
          label: "Decline the call, and tell Charlotte why.",
          risk: "Your mother will hear of it by dinner, and the list has two names left.",
          told: "{first} declined Mr. Collins, and told Charlotte the reason.",
          changed: "Your mother’s list has two names left, and Charlotte knows why.",
          next: "two-names",
        },
        {
          id: "meryton",
          label: "Walk to Meryton, where Mr. Ashby is staying at the inn.",
          risk: "A lady who seeks out a gentleman is talked of, and he insulted you once.",
          told: "{first} put on a bonnet and walked to Meryton, where Mr. Ashby was said to be staying.",
          changed: "Meryton will talk of your walk by evening.",
          next: "inn",
        },
      ],
    },
    quarter: {
      title: "A Quarter of an Hour",
      ending: "lost",
      paragraphs: [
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
        {
          id: "wr3",
          text: "His first reason was the example of his patroness, and it took eleven minutes. His second was his own happiness, which he dealt with more briefly, as a man touches on a subject he does not consider his strongest. It was during the third, which concerned the entail, that {first} saw Charlotte Lucas walk past the window for the second time, very slowly, without looking in.",
        },
      ],
    },
    "two-names": {
      title: "Two Names Left",
      ending: "won",
      paragraphs: [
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
    inn: {
      title: "The Inn at Meryton",
      ending: "won",
      paragraphs: [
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
  },
  endings: {
    won: {
      outcome: "won",
      line: "{first} was married at Longbourn church in April, to a man who listened.",
      epilogue: [
        {
          id: "ww1",
          text: "{first} was married at Longbourn church in April, in a pelisse that had been altered twice, to a man who listened to the end of sentences and sometimes past it. {first}’s mother wept through the service and said afterwards she had always known.",
        },
        {
          id: "ww2",
          text: "Charlotte stood up at the wedding, as Mrs. Collins, and was the only person present who could say with perfect honesty that the list had worked out for everyone on it.",
        },
      ],
    },
    lost: {
      outcome: "lost",
      line: "Every name on the list was married by midsummer, and none of them to {first}.",
      epilogue: [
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
};

const stories = [ledger, engagement];

export function getStory(slug: string) {
  return stories.find((s) => s.slug === slug) ?? null;
}

/** The choices behind each sample state, so a state reads the same for everyone. */
export const SAMPLE_PATHS: Record<string, { won: string[]; lost: string[]; caught?: string[]; turn: string[] }> = {
  "lamplighters-ledger": {
    turn: ["follow"],
    won: ["holmes", "trap"],
    lost: ["tell", "yard"],
    caught: ["follow", "office"],
  },
  "winter-engagement": {
    turn: ["meryton"],
    won: ["meryton"],
    lost: ["receive"],
  },
};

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
