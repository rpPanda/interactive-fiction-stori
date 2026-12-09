// The kit's closed vocabulary (plan/book-engine/g-art-and-vibe.md, G9): every design variable beyond today's look, with
// its closed list of values or bounded range, and a default that reproduces today's reading page exactly. A leaf module:
// it imports nothing of the app, so lib/look.ts (the CSS variables) and lib/kit.ts (the schema and its checks) can both
// read it. Adding a value is a code change with tests, never something a model or an author invents; nothing here is
// free text except the page's own words, which are short, plain and checked.

import { z } from "zod";

export const TEXTURES = ["none", "laid", "wove", "vellum", "fog-grain", "foxing"] as const;

export const JUSTIFICATIONS = ["ragged", "justified"] as const; // both hyphenate
export const PARAGRAPHS = ["spaced", "indented"] as const;
export const FIRST_LINES = ["plain", "small-caps", "spaced-capitals"] as const;
export const HEADING_CASES = ["as-set", "small-caps", "capitals"] as const;
export const HEADING_ALIGNS = ["left", "centre"] as const;
export const FIGURES = ["oldstyle", "lining"] as const;

export const CHAPTER_NUMBERS = ["word", "roman", "arabic", "ornamental"] as const;
export const INITIALS = ["none", "raised", "dropped", "picture"] as const;
export const EPIGRAPHS = ["none", "source", "invented"] as const;
export const HEADPIECES = ["none", "rule", "ornament", "picture"] as const;

export const SCENE_BREAKS = ["blank", "asterism", "dots", "fleuron"] as const;
/** "base" is the look's own chapter close (marks.close); the others are ornaments beyond today's three. */
export const CLOSE_MARKS = ["base", "fleuron", "asterism", "dots"] as const;
export const SECTION_MARKS = ["heading", "scene", "rule"] as const;

/** "base" is the look's own choice mark (marks.choice); the others are marks beyond today's three. */
export const CHOICE_MARKS_EXTRA = ["base", "manicule", "seal", "numbered", "tab"] as const;
export const LEGENDS = ["question", "name"] as const;
export const TOLD_STYLES = ["italic", "roman"] as const;

export const DOCUMENT_FORMS = ["letter", "diary", "telegram", "testimony", "cutting", "caseFile"] as const;
export const DOCUMENT_TINTS = ["none", "warm", "cool", "grey"] as const;
export const DOCUMENT_RULES = ["none", "hair", "double"] as const;
export const DOCUMENT_TEMPLATES = ["plain", "set", "boxed"] as const;

export const ARRIVALS = ["flood", "wash", "fade", "none"] as const;
export const REVEALS = ["rise", "fade", "bleed"] as const;
export const TEMPOS = ["slow", "measured", "brisk"] as const;

export const PICTURE_FREQUENCIES = ["place", "part", "chapter"] as const;
export const COVER_TREATMENTS = ["plate", "framed", "type"] as const;

export const FOOTNOTES = ["off", "on"] as const;
export const WHOS_WHO = ["journal", "margin"] as const;
export const RUNNING_HEADS = ["title", "world", "chapter"] as const;

// Motion. Durations are those of today's page at the "measured" tempo (read.module.css); the tempo scales them, and every
// value has a reduced-motion form: a plain fade, or nothing.

export const TEMPO_SCALE: Record<(typeof TEMPOS)[number], number> = { slow: 1.25, measured: 1, brisk: 0.7 };
/** The whole arrival, from its first delay to its last fade, in ms at "measured": the flood holds 400ms, then eases 1500ms. */
export const ARRIVAL_MS: Record<(typeof ARRIVALS)[number], number> = { flood: 1900, wash: 1500, fade: 900, none: 0 };
/** A new passage or chapter's arrival, in ms at "measured". */
export const REVEAL_MS: Record<(typeof REVEALS)[number], number> = { rise: 700, fade: 600, bleed: 900 };
/** The column's rise when a book opens, in ms at "measured". */
export const RISE_MS = 900;
export const REDUCED_FORM: { arrival: Record<(typeof ARRIVALS)[number], "fade" | "none">; reveal: Record<(typeof REVEALS)[number], "fade"> } = {
  arrival: { flood: "fade", wash: "fade", fade: "fade", none: "none" },
  reveal: { rise: "fade", fade: "fade", bleed: "fade" },
};
/** Every rise, slide and bleed becomes a linear fade of this length, and the arrival's settle takes the second. */
export const REDUCED_FADE_MS = 300;
export const REDUCED_SETTLE_MS = 450;
/** The longest any one motion may run, at any tempo. */
export const MAX_MOTION_MS = 2400;

// Assets. A texture or ornament is a small file (sanitised SVG, or a tileable image) drawn once, in G12. The sizes here are
// what each must stay under; checkKit adds up those a kit uses against the budget.

export const TEXTURE_MAX_BYTES = 12_000;
export const ORNAMENT_MAX_BYTES = 4_000;
export const ASSET_BUDGET_BYTES = 20_000;
/** At most this many font files on first load: the heading face, and the body face in roman and italic. */
export const MAX_FONT_FILES = 3;

export const ASSET_BYTES: Record<string, number> = {
  "texture:laid": 6_000,
  "texture:wove": 5_000,
  "texture:vellum": 7_000,
  "texture:fog-grain": 9_000,
  "texture:foxing": 12_000,
  "ornament:fleuron": 2_400,
  "ornament:asterism": 500,
  "ornament:dots": 300,
  "ornament:headpiece": 3_200,
  "ornament:numerals": 2_000,
  "ornament:manicule": 1_800,
  "ornament:seal": 3_000,
  "ornament:tab": 1_200,
};

// The page's own words.

export const WORD_MAX = 24;
/** Letters, digits, spaces and plain punctuation: nothing that is markup, a url or a style. */
export const SAFE_WORDS = /^[\p{L}\p{N} .,;:!?'’“”"—–-]+$/u;
/** A word that implies a score, a risk, a cost or a verdict: the page never uses one (DESIGN.md, the reading page). */
export const FORBIDDEN_WORDS = [
  "score", "scores", "scored", "points", "risk", "risks", "risky", "danger", "dangerous", "verdict", "guilty", "innocent",
  "win", "wins", "won", "winner", "lose", "loses", "lost", "loss", "fail", "failed", "failure", "success", "succeeded",
  "level", "levels", "rank", "ranking", "stats", "health", "damage", "penalty", "reward", "bonus", "cost", "costs",
  "consequence", "consequences", "progress",
] as const;
const FORBIDDEN = new RegExp(`\\b(${FORBIDDEN_WORDS.join("|")})\\b`, "i");

/** The forbidden word in a string, if any. */
export const forbiddenWord = (text: string) => FORBIDDEN.exec(text)?.[1].toLowerCase() ?? null;

const words = (about: string) =>
  z
    .string()
    .trim()
    .min(1)
    .max(WORD_MAX)
    .regex(SAFE_WORDS, "plain words and punctuation only")
    .superRefine((text, ctx) => {
      const word = forbiddenWord(text);
      if (word) ctx.addIssue({ code: "custom", message: `"${word}" implies a score, risk or verdict; the page never says one` });
    })
    .describe(about);

/** Short checked lists the editor and the drafter offer; any other words within the limit pass the same checks. */
export const WORD_SUGGESTIONS = {
  journal: ["Journal", "Casebook", "Commonplace book", "Diary", "Notebook"],
  continue: ["Continue", "Turn the page", "Read on"],
  end: ["The end.", "Finis", "Fin."],
} as const;

// The schemas of the groups. Every object is strict: a field that is not in the vocabulary fails.

export const PaperSchema = z.strictObject({
  texture: z.enum(TEXTURES),
  vignette: z.number().min(0).max(1), // strength of the page's edge shading
  margin: z.number().min(0.75).max(1.5), // the side margin, as a multiple of today's
});

export const TypeSchema = z.strictObject({
  justify: z.enum(JUSTIFICATIONS),
  paragraph: z.enum(PARAGRAPHS),
  firstLine: z.enum(FIRST_LINES), // the first line of a chapter
  headingCase: z.enum(HEADING_CASES),
  headingAlign: z.enum(HEADING_ALIGNS),
  figures: z.enum(FIGURES),
});

export const OpeningsSchema = z.strictObject({
  number: z.enum(CHAPTER_NUMBERS),
  initial: z.enum(INITIALS),
  initialLines: z.number().int().min(2).max(4), // lines a dropped cap spans
  epigraph: z.enum(EPIGRAPHS),
  headpiece: z.enum(HEADPIECES),
});

export const BreaksSchema = z.strictObject({
  scene: z.enum(SCENE_BREAKS),
  close: z.enum(CLOSE_MARKS),
  sections: z.enum(SECTION_MARKS), // where the teller changes inside a chapter
});

export const ChoicesSchema = z.strictObject({
  mark: z.enum(CHOICE_MARKS_EXTRA),
  legend: z.enum(LEGENDS),
  told: z.enum(TOLD_STYLES),
});

export const DocumentsSchema = z.strictObject({
  tint: z.enum(DOCUMENT_TINTS),
  rule: z.enum(DOCUMENT_RULES),
  letter: z.enum(DOCUMENT_TEMPLATES),
  diary: z.enum(DOCUMENT_TEMPLATES),
  telegram: z.enum(DOCUMENT_TEMPLATES),
  testimony: z.enum(DOCUMENT_TEMPLATES),
  cutting: z.enum(DOCUMENT_TEMPLATES),
  caseFile: z.enum(DOCUMENT_TEMPLATES),
});

export const MotionSchema = z.strictObject({
  arrival: z.enum(ARRIVALS),
  reveal: z.enum(REVEALS),
  tempo: z.enum(TEMPOS),
});

export const PicturesSchema = z.strictObject({
  /** The image-style pack (packs/image/) the world's pictures are drawn with. */
  style: z.string().max(40).regex(/^[a-z][a-z0-9-]{0,39}$/, "an image style's id, such as plate-landscape"),
  frequency: z.enum(PICTURE_FREQUENCIES),
  cover: z.enum(COVER_TREATMENTS),
});

export const WordsSchema = z.strictObject({
  journal: words("The journal's name"),
  continue: words("The Continue control"),
  end: words("The end line"),
  runningHead: z.enum(RUNNING_HEADS),
});

export const MarginaliaSchema = z.strictObject({
  footnotes: z.enum(FOOTNOTES),
  whosWho: z.enum(WHOS_WHO),
});

/** The groups of the kit, by key, beside the look's own fields. */
export const GROUP_SHAPES = {
  paper: PaperSchema,
  type: TypeSchema,
  openings: OpeningsSchema,
  breaks: BreaksSchema,
  choices: ChoicesSchema,
  documents: DocumentsSchema,
  motion: MotionSchema,
  pictures: PicturesSchema,
  words: WordsSchema,
  marginalia: MarginaliaSchema,
} as const;

export type Groups = { [K in keyof typeof GROUP_SHAPES]: z.infer<(typeof GROUP_SHAPES)[K]> };

/** The names the plan's G9 table gives each group. */
export const GROUP_LABELS = {
  paper: "Paper",
  type: "Type",
  openings: "Chapter openings",
  breaks: "Breaks and closes",
  choices: "Choices",
  documents: "Documents",
  motion: "Motion",
  pictures: "Pictures",
  words: "Words of the page",
  marginalia: "Marginalia",
} as const satisfies Record<keyof Groups, string>;

/** The default image style: today's place plates (packs/image/plate-landscape@1). */
export const DEFAULT_IMAGE_STYLE = "plate-landscape";

/** Every variable's default: the value at which the reading page is today's page. */
export const DEFAULT_GROUPS: Groups = {
  paper: { texture: "none", vignette: 0, margin: 1 },
  type: { justify: "ragged", paragraph: "spaced", firstLine: "plain", headingCase: "as-set", headingAlign: "left", figures: "oldstyle" },
  openings: { number: "word", initial: "none", initialLines: 3, epigraph: "none", headpiece: "none" },
  breaks: { scene: "blank", close: "base", sections: "heading" },
  choices: { mark: "base", legend: "question", told: "italic" },
  documents: { tint: "none", rule: "hair", letter: "plain", diary: "plain", telegram: "plain", testimony: "plain", cutting: "plain", caseFile: "plain" },
  motion: { arrival: "flood", reveal: "rise", tempo: "measured" },
  pictures: { style: DEFAULT_IMAGE_STYLE, frequency: "place", cover: "plate" },
  words: { journal: "Journal", continue: "Continue", end: "The end.", runningHead: "title" },
  marginalia: { footnotes: "off", whosWho: "journal" },
};

/** A copy of the defaults, to build a kit from. */
export const defaultGroups = (): Groups => structuredClone(DEFAULT_GROUPS);

/** The motion a kit's arrival, reveal and rise come to, in ms, at its tempo. */
export function motionMs(motion: Groups["motion"]) {
  const scale = TEMPO_SCALE[motion.tempo];
  return {
    arrival: Math.round(ARRIVAL_MS[motion.arrival] * scale),
    reveal: Math.round(REVEAL_MS[motion.reveal] * scale),
    rise: Math.round(RISE_MS * scale),
  };
}
