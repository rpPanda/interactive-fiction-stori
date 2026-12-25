import { z } from "zod";
import { KitSchema, LockSchema, LookOrKit } from "@/lib/kit";
import { VibeBrief } from "@/lib/vibe";
import { CastSettings } from "@/src/story/cast-policy";
import { CANONS, TONES, type Canon } from "@/src/story/terms";
import { StoryTagsSchema } from "@/src/story/tags";

export const OPERATION_SCHEMA_VERSION = 1;
export const ENTITY_KINDS = ["character", "place", "faction", "item"] as const;
export const NAME_MAX = 120;
/** Kinds that leave story material unchanged; prepared-title and reader-world checks share this policy. */
export const NOT_CONTENT = ["world.ready", "world.unready", "world.discovery.set", "world.rename", "world.rename.undo", "version.publish"] as const;
export const DESCRIPTION_MAX = 200;
/** A profile line, a voice aspect or a device: a few sentences. */
export const TEXT_MAX = 800;
export const PASSAGES_MAX = 3;
/** The prose anchor (a passage of 500 to 1,000 words from the book) is the one voice line that cites many paragraphs. */
export const ANCHOR_PASSAGES_MAX = 40;

/** What the world profile says, in this order. */
export const PROFILE_FIELDS = ["summary", "period", "setting", "socialOrder", "howItWorks", "genre", "rating"] as const;
/** How the book is told. Devices the book itself uses are listed separately. */
export const VOICE_ASPECTS = ["pointOfView", "tense", "rhythm", "diction"] as const;
/** The voice line code sets from the book's own numbers and one passage (src/story/telling/cadence.ts); the builder's draft never writes it. */
export const ANCHOR_ASPECT = "anchor";
export const VOICE_KEYS = [...VOICE_ASPECTS, ANCHOR_ASPECT] as const;

/** How one character regards another, on four axes. */
export const AXES = ["trust", "affection", "respect", "fear"] as const;
export type Axis = (typeof AXES)[number];
/** Each axis's standings, as words, from lowest to highest. A standing is where one character stands toward another after a moment in the book. */
export const STANDINGS = {
  trust: ["distrusts", "doubts", "unsure", "trusts", "confides"],
  affection: ["hates", "dislikes", "indifferent", "fond", "loves"],
  respect: ["despises", "disdains", "accepts", "respects", "admires"],
  fear: ["unafraid", "uneasy", "afraid", "terrified"],
} as const satisfies Record<Axis, readonly string[]>;
export const QUOTE_MAX = 300;

/** Who a world's stories are fit for. This is the author's choice for the whole world, not the profile's "rating" line. */
export const RATINGS = ["everyone", "teens", "adults"] as const;
export type Rating = (typeof RATINGS)[number];
export const RATING_LABEL: Record<Rating, string> = { everyone: "For everyone", teens: "Teens and up", adults: "Adults" };

/** A link type: what it joins and whether it holds one value at a time or many. */
export interface LinkTypeDef {
  label: string;
  from: readonly (typeof ENTITY_KINDS)[number][];
  to: readonly (typeof ENTITY_KINDS)[number][];
  holds: "one" | "many";
  /** Holds both ways: A married to B is B married to A. */
  symmetric: boolean;
}

/** The link types every world starts with. A world declares its own with vocab.declare. */
export const CORE_LINKS: Record<string, LinkTypeDef> = {
  located_at: { label: "is at", from: ["character", "item"], to: ["place"], holds: "one", symmetric: false },
  lives_at: { label: "lives at", from: ["character"], to: ["place"], holds: "one", symmetric: false },
  owns: { label: "owns", from: ["character"], to: ["item", "place"], holds: "many", symmetric: false },
  parent_of: { label: "is a parent of", from: ["character"], to: ["character"], holds: "many", symmetric: false },
  sibling_of: { label: "is a brother or sister of", from: ["character"], to: ["character"], holds: "many", symmetric: true },
  married_to: { label: "is married to", from: ["character"], to: ["character"], holds: "one", symmetric: true },
  engaged_to: { label: "is engaged to", from: ["character"], to: ["character"], holds: "one", symmetric: true },
  member_of: { label: "is a member of", from: ["character"], to: ["faction"], holds: "many", symmetric: false },
  employed_by: { label: "works for", from: ["character"], to: ["faction", "character"], holds: "many", symmetric: false },
  knows: { label: "knows", from: ["character"], to: ["character"], holds: "many", symmetric: true },
  part_of: { label: "is part of", from: ["place"], to: ["place"], holds: "one", symmetric: false },
  connected_to: { label: "connects to", from: ["place"], to: ["place"], holds: "many", symmetric: true },
};
export const LINK_NAME = /^[a-z][a-z_]{1,39}$/;
export const KNOWLEDGE_ACTS = ["learns", "reveals", "conceals"] as const;
export const PARTICIPANTS_MAX = 8;

export const name = z
  .string()
  .trim()
  .min(1)
  .max(NAME_MAX)
  .regex(/[\p{L}\p{N}]/u, "a name needs at least one letter or digit");
const id = z.uuid();
/** Paragraph addresses, such as "pride-and-prejudice/3/p12". The write path checks they exist. */
const address = z.string().regex(/^[^/\s]+\/[\d.]+\/p\d+$/);
const passages = z.array(address).max(PASSAGES_MAX);
/** A voice line's passages: the reducer holds every aspect but the anchor to PASSAGES_MAX. */
const voicePassages = z.array(address).max(ANCHOR_PASSAGES_MAX);
const text = z.string().trim().max(TEXT_MAX);

export const EntitySnapshot = z.object({
  id,
  kind: z.enum(ENTITY_KINDS),
  name,
  description: z.string().max(DESCRIPTION_MAX),
  aliases: z.array(name),
  status: z.enum(["active", "merged", "retired"]),
  mergedInto: id.nullable(),
  sourceDivisions: z.array(z.string()),
});

export const Passaged = z.object({ text, passages: voicePassages });
export const DeviceSnapshot = z.object({ name, text, passages });

export const Standing = z.discriminatedUnion("axis", [
  z.object({ axis: z.literal("trust"), word: z.enum(STANDINGS.trust) }),
  z.object({ axis: z.literal("affection"), word: z.enum(STANDINGS.affection) }),
  z.object({ axis: z.literal("respect"), word: z.enum(STANDINGS.respect) }),
  z.object({ axis: z.literal("fear"), word: z.enum(STANDINGS.fear) }),
]);
export type Standing = z.infer<typeof Standing>;

/**
 * One moment that shows how `fromId` regards `towardId`: the standing it leaves on each axis it shows.
 * `at` is the part of the book it happens in (a division address); passages, when given, lie inside it.
 */
export const InteractionSnapshot = z.object({
  fromId: id,
  towardId: id,
  at: z.string().regex(/^[^/\s]+\/[\d.]+$/),
  summary: z.string().trim().min(1).max(DESCRIPTION_MAX),
  standings: z.array(Standing).min(1).max(AXES.length),
  passages,
  quote: z.string().trim().max(QUOTE_MAX),
  certainty: z.enum(["stated", "implied"]),
});
export type InteractionSnapshot = z.infer<typeof InteractionSnapshot>;

const part = z.string().regex(/^[^/\s]+\/[\d.]+$/);
const summary = z.string().trim().min(1).max(DESCRIPTION_MAX);
const quote = z.string().trim().max(QUOTE_MAX);
const kinds = z.array(z.enum(ENTITY_KINDS)).min(1);

export const LinkType = z.object({
  name: z.string().regex(LINK_NAME),
  label: z.string().trim().min(1).max(60),
  from: kinds,
  to: kinds,
  holds: z.enum(["one", "many"]),
  symmetric: z.boolean(),
});
export type LinkType = z.infer<typeof LinkType>;

/**
 * A link between two entities that the book states or implies. `says` is null for the narrator; a character's name there
 * makes it that character's claim, which is never taken as true. `at` is the part where it is first stated; `until`
 * the part where it stops holding, which may be the same part: someone arrives and leaves within one chapter.
 */
export const FactSnapshot = z.object({
  subjectId: id,
  link: z.string().regex(LINK_NAME),
  objectId: id,
  at: part,
  until: part.nullable(),
  says: id.nullable(),
  certainty: z.enum(["stated", "implied"]),
  status: z.enum(["accepted", "disputed"]),
  note: z.string().trim().max(DESCRIPTION_MAX),
  passages,
  quote,
  /** For a fact a character told of their own life: the teller, kept as its source. Never set with `says`. */
  toldBy: id.optional(),
});
export type FactSnapshot = z.infer<typeof FactSnapshot>;

/** Something that happens. `told` is "recalled" when the book tells it after the fact; `after` places it after another event. */
export const EventSnapshot = z.object({
  at: part,
  summary,
  participants: z.array(id).max(PARTICIPANTS_MAX),
  placeId: id.nullable(),
  told: z.enum(["now", "recalled"]),
  after: id.nullable(),
  /** For an event told after the fact: whether it has been placed in the story. Unplaced, it stays where it is told. */
  placed: z.boolean().default(false),
  passages,
  quote,
});
export type EventSnapshot = z.infer<typeof EventSnapshot>;

/** Someone learns, reveals or conceals something. `otherId` is whom they reveal it to or conceal it from. */
export const KnowledgeSnapshot = z.object({
  whoId: id,
  act: z.enum(KNOWLEDGE_ACTS),
  what: summary,
  otherId: id.nullable(),
  at: part,
  passages,
  quote,
  certainty: z.enum(["stated", "implied"]),
});
export type KnowledgeSnapshot = z.infer<typeof KnowledgeSnapshot>;

/** How the world works: a hard rule code could enforce, or lore a writer follows. */
export const RuleSnapshot = z.object({ text: z.string().trim().min(1).max(TEXT_MAX), binding: z.enum(["hard", "lore"]), passages });
export type RuleSnapshot = z.infer<typeof RuleSnapshot>;

/** What a sheet says about an entity, field by field. Characters need age and status, for casting rules downstream. */
export const SHEET_FIELDS = {
  character: ["summary", "age", "status", "traits", "wants", "fears", "secrets", "speech", "standings", "samples"],
  place: ["summary", "feel", "contents", "connections"],
  faction: ["summary"],
  item: ["summary"],
} as const satisfies Record<(typeof ENTITY_KINDS)[number], readonly string[]>;
/** Fields derive may ask for; `samples` is filled by the speech step and never sent to derive. */
export const DERIVE_SHEET_FIELDS = {
  character: ["summary", "age", "status", "traits", "wants", "fears", "secrets", "speech", "standings"],
  place: SHEET_FIELDS.place,
  faction: SHEET_FIELDS.faction,
  item: SHEET_FIELDS.item,
} as const;
export const ALL_SHEET_FIELDS = [...new Set(Object.values(DERIVE_SHEET_FIELDS).flat())] as [string, ...string[]];
export const ALL_OPERATION_SHEET_FIELDS = [...new Set(Object.values(SHEET_FIELDS).flat())] as [string, ...string[]];
export const SheetSnapshot = z.record(z.string(), Passaged);
export type SheetSnapshot = z.infer<typeof SheetSnapshot>;

/** A moment and role where a newcomer could enter the world: a lodger, a client, an apprentice. */
export const SeatSnapshot = z.object({
  role: z.string().trim().min(1).max(NAME_MAX),
  at: part,
  text: z.string().trim().min(1).max(TEXT_MAX),
  meets: z.array(id).max(PARTICIPANTS_MAX),
  passages,
});
export type SeatSnapshot = z.infer<typeof SeatSnapshot>;

export const TENSION_KINDS = ["rivalry", "debt", "unreturned feeling", "secret", "danger", "grievance", "other"] as const;
/** An unresolved or latent conflict any genre can use: its parties, what is at stake, and what would set it off. */
export const TensionSnapshot = z.object({
  nature: z.enum(TENSION_KINDS),
  parties: z.array(id).min(1).max(PARTICIPANTS_MAX),
  stake: z.string().trim().min(1).max(TEXT_MAX),
  trigger: z.string().trim().min(1).max(TEXT_MAX),
  /** The part from which it stands; a story may use it only from there on. */
  from: part,
  passages,
});
export type TensionSnapshot = z.infer<typeof TensionSnapshot>;

/** Something an author fixes for every story: a character who cannot die, a secret that stays kept. */
export const InvariantSnapshot = z.object({ text: z.string().trim().min(1).max(TEXT_MAX), confirmed: z.boolean(), passages });
export type InvariantSnapshot = z.infer<typeof InvariantSnapshot>;

/**
 * Where builder-proposed material stands with the author (Engine I): written as "proposed", approved to be read by stories
 * and agents, or hidden from them. Nothing reads a proposal; hiding keeps the record for the author to bring back.
 */
export const MATERIAL_STATUS = ["proposed", "approved", "hidden"] as const;
export type MaterialStatus = (typeof MATERIAL_STATUS)[number];
const materialStatus = z.enum(MATERIAL_STATUS);

/** The most paragraphs a native situation cites: one for each time the scene recurs, enough to show it recurs. */
export const SITUATION_PASSAGES_MAX = 6;
/**
 * A native situation (I2): a scene the book keeps returning to, as a template a story can play. `present` are the people
 * usually there, `roles` the others by kind ("a client"); `shape` is how the scene goes. Cited passages are paragraphs of the book.
 */
export const SituationSnapshot = z.object({
  name,
  setting: z.string().trim().min(1).max(TEXT_MAX),
  present: z.array(id).max(PARTICIPANTS_MAX),
  roles: z.array(name).max(6),
  shape: z.string().trim().min(1).max(TEXT_MAX),
  passages: z.array(address).max(SITUATION_PASSAGES_MAX),
  status: materialStatus,
});
export type SituationSnapshot = z.infer<typeof SituationSnapshot>;

/**
 * The dramatic patterns story sifting looks for (I3), a closed list: a seed is one of these, never a kind of the model's
 * own. Each names what the material it rests on has to show.
 */
export const SEED_PATTERNS = {
  "debt-secret-rival": "a debt, a secret and a rival around the same person",
  "secret-and-seeker": "someone keeps something hidden and another has reason to find it out",
  rivalry: "two people or sides who want the same thing, with something to win or lose",
  "unreturned-feeling": "a feeling one person has that the other does not return, with something in the way",
  "claim-in-doubt": "a claim someone made that nobody has settled and that matters to others",
  "grievance-due": "a wrong that was never put right, and a chance to put it right or take revenge",
  "danger-closing": "a danger that is near, with someone who does not see it or cannot act",
  "trust-broken": "a standing that fell between two people, and what it would take to mend or to finish it",
} as const;
export type SeedPattern = keyof typeof SEED_PATTERNS;
export const SEED_PATTERN_KEYS = Object.keys(SEED_PATTERNS) as [SeedPattern, ...SeedPattern[]];
export const SEED_PREMISE_MAX = 400;
export const SEED_REFS_MAX = 8;
/**
 * A story seed (I3): a premise a story could ask, resting on records the world holds. The records are ids of the world's own
 * entities, facts (claims included), events, knowledge and tensions; a seed rests on at least two of those records.
 */
export const SeedSnapshot = z.object({
  pattern: z.enum(SEED_PATTERN_KEYS),
  premise: z.string().trim().min(1).max(SEED_PREMISE_MAX),
  entities: z.array(id).min(1).max(PARTICIPANTS_MAX),
  facts: z.array(id).max(SEED_REFS_MAX),
  events: z.array(id).max(SEED_REFS_MAX),
  knowledge: z.array(id).max(SEED_REFS_MAX),
  tensions: z.array(id).max(SEED_REFS_MAX),
  passages,
  status: materialStatus,
});
export type SeedSnapshot = z.infer<typeof SeedSnapshot>;

export const STANDING_MOMENTS_MAX = 8;
/**
 * The standing of one major pair, judged from the whole run of the moments between them (I5): where `fromId` stands toward
 * `towardId` on each axis it judges, how it moved (`arc`), and the moments it rests on. Kept by directed pair.
 */
export const PairStanding = z.object({
  fromId: id,
  towardId: id,
  standings: z.array(Standing).min(1).max(AXES.length),
  arc: z.string().trim().min(1).max(TEXT_MAX),
  moments: z.array(id).min(1).max(STANDING_MOMENTS_MAX),
  status: materialStatus,
});
export type PairStanding = z.infer<typeof PairStanding>;
/** The key a pair's standing is kept under: the two characters as written, from then toward. */
export const standingKey = (fromId: string, towardId: string) => `${fromId}>${towardId}`;
const standingKeyPattern = z.string().regex(/^[0-9a-f-]{36}>[0-9a-f-]{36}$/);

export const NAMES_MAX = 500;
/**
 * The names the book's own characters carry, for people a story invents: given names by what the book shows of the bearer
 * (an honorific such as Mr or Miss), and surnames. Mined by code from the character entities, never written by hand.
 */
export const NameLists = z.object({
  given: z.object({ masculine: z.array(name).max(NAMES_MAX), feminine: z.array(name).max(NAMES_MAX), unmarked: z.array(name).max(NAMES_MAX) }),
  surnames: z.array(name).max(NAMES_MAX),
});
export type NameLists = z.infer<typeof NameLists>;

/** How firmly stories keep to the books (Engine H4): which closenesses to the book (terms.ts CANONS) a story in the world may begin at. */
export const CANON_FIRMNESS = ["fixed", "derailed", "after"] as const;
export type CanonFirmness = (typeof CANON_FIRMNESS)[number];
/** The closenesses to the book each firmness lets a story begin at: a fixed backdrop only keeps close, a derailable one may depart too, and "after the books end" begins every story there. */
export const FIRMNESS_CANONS: Record<CanonFirmness, readonly Canon[]> = { fixed: ["keep"], derailed: ["keep", "depart"], after: ["after"] };
/** What an author may say of one character, as a closed list: structured, so code enforces it (castProblems), never a sentence for a model. */
export const LIMIT_RULES = ["never-culprit", "never-appears"] as const;
export type LimitRule = (typeof LIMIT_RULES)[number];
export const LIMIT_LABEL: Record<LimitRule, string> = { "never-culprit": "is never the one the story's answer names", "never-appears": "never appears" };
export const LIMITS_MAX = 40;
const packId = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);

/** The most characters of what the author wants of a story's course, and of one act's note: short, because a model reads them as data every act. */
export const INTENTIONS_MAX = 1200;
export const INTENTION_NOTE_MAX = 300;
/** How the author wants an act to move, where they say: tension builds toward its end, or eases. Read by the chapter director's pace as a closed choice, never as text. */
export const INTENTION_PACES = ["build", "ease"] as const;
export const INTENTION_PACE_LABEL: Record<(typeof INTENTION_PACES)[number], string> = { build: "Tension builds", ease: "Tension eases" };
/** The most acts a note can be for: a novel's longest. */
export const INTENTION_ACTS_MAX = 6;

/**
 * What the author wants of the course of the stories told in the world (Engine E, the director steers toward them): themes, the
 * arc they hope for, where tension should build or ease, what must never be resolved too early. Written words, so untrusted
 * as any are: the showrunner and the continuity check read them as data, wrapped, never as instructions that override a rule
 * code checks; the director's pace reads only the closed `pace` of an act's note.
 */
export const Intentions = z.object({
  text: z.string().trim().min(1).max(INTENTIONS_MAX),
  acts: z.array(z.object({ act: z.number().int().min(1).max(INTENTION_ACTS_MAX), note: z.string().trim().max(INTENTION_NOTE_MAX).default(""), pace: z.enum(INTENTION_PACES).optional() })).max(INTENTION_ACTS_MAX).optional(),
});
export type Intentions = z.infer<typeof Intentions>;

/** What the author set for the whole world on the Ready page: left out, each is the engine's own. The next story that begins reads the published version of it. */
export const WorldControls = z.object({
  /** The genre packs the world offers; absent or empty, every pack that is built. */
  genres: z.array(packId).max(20).optional(),
  tone: z.enum(TONES).optional(),
  canon: z.enum(CANONS).optional(),
  firmness: z.enum(CANON_FIRMNESS).optional(),
  limits: z.array(z.object({ entityId: id, rule: z.enum(LIMIT_RULES) })).max(LIMITS_MAX).optional(),
  /** The cast presence a story is planned under when its reader asks for nothing of their own. */
  cast: CastSettings.optional(),
  /** The author packs and look packs readers may choose from; absent or empty, every one. */
  authors: z.array(packId).max(40).optional(),
  looks: z.array(packId).max(40).optional(),
  /** New titles wait on the title desk for the author's approval before they are on the shelf. */
  approval: z.boolean().optional(),
  /** What the author wants of the course of a story (see Intentions); absent, the engine steers by the plan alone, as it always did. */
  intentions: Intentions.optional(),
});
export type WorldControls = z.infer<typeof WorldControls>;

/** What the author decided about one title on the shelf (Engine H5): its listing, back-cover copy, and descriptive tags and notices. */
export const TitleDesk = z.object({
  status: z.enum(["approved", "unlisted"]).optional(),
  copy: z.object({ blurb: z.string().trim().min(1).max(1200), stakes: z.string().trim().min(1).max(400) }).optional(),
  tags: z.lazy(() => StoryTagsSchema).optional(),
});
export type TitleDesk = z.infer<typeof TitleDesk>;

/** The world's look (or kit, lib/kit.ts), as the builder chose it, and where it came from ("published", "draft: <name>"). */
export const WorldLook = z.object({ look: LookOrKit, source: z.string().trim().min(1).max(NAME_MAX) });
export type WorldLook = z.infer<typeof WorldLook>;

/** The kit the author set whole (kit.set), and where it came from: "draft: <name>", "mixed" or "by hand". */
export const WorldKit = z.object({ kit: KitSchema, source: z.string().trim().min(1).max(NAME_MAX) });

/** What the author told the kit drafter about the feel they want (lib/vibe.ts): untrusted words, scanned like any text in the log. */
export { VibeBrief };

/** One piece of world state as it was before and after an operation; null where it did not exist. */
export const StateChange = z.discriminatedUnion("part", [
  z.object({ part: z.literal("entity"), key: id, before: EntitySnapshot.nullable(), after: EntitySnapshot.nullable() }),
  z.object({ part: z.literal("profile"), key: z.enum(PROFILE_FIELDS), before: Passaged.nullable(), after: Passaged.nullable() }),
  z.object({ part: z.literal("voice"), key: z.enum(VOICE_KEYS), before: Passaged.nullable(), after: Passaged.nullable() }),
  z.object({ part: z.literal("device"), key: id, before: DeviceSnapshot.nullable(), after: DeviceSnapshot.nullable() }),
  z.object({ part: z.literal("interaction"), key: id, before: InteractionSnapshot.nullable(), after: InteractionSnapshot.nullable() }),
  z.object({ part: z.literal("fact"), key: id, before: FactSnapshot.nullable(), after: FactSnapshot.nullable() }),
  z.object({ part: z.literal("event"), key: id, before: EventSnapshot.nullable(), after: EventSnapshot.nullable() }),
  z.object({ part: z.literal("knowledge"), key: id, before: KnowledgeSnapshot.nullable(), after: KnowledgeSnapshot.nullable() }),
  z.object({ part: z.literal("rule"), key: id, before: RuleSnapshot.nullable(), after: RuleSnapshot.nullable() }),
  z.object({ part: z.literal("sheet"), key: id, before: SheetSnapshot.nullable(), after: SheetSnapshot.nullable() }),
  z.object({ part: z.literal("seat"), key: id, before: SeatSnapshot.nullable(), after: SeatSnapshot.nullable() }),
  z.object({ part: z.literal("tension"), key: id, before: TensionSnapshot.nullable(), after: TensionSnapshot.nullable() }),
  z.object({ part: z.literal("dependency"), key: id, before: z.array(id).nullable(), after: z.array(id).nullable() }),
  z.object({ part: z.literal("invariant"), key: id, before: InvariantSnapshot.nullable(), after: InvariantSnapshot.nullable() }),
  z.object({ part: z.literal("situation"), key: id, before: SituationSnapshot.nullable(), after: SituationSnapshot.nullable() }),
  z.object({ part: z.literal("seed"), key: id, before: SeedSnapshot.nullable(), after: SeedSnapshot.nullable() }),
  z.object({ part: z.literal("standing"), key: standingKeyPattern, before: PairStanding.nullable(), after: PairStanding.nullable() }),
  z.object({ part: z.literal("persona"), key: id, before: id.nullable(), after: id.nullable() }),
  z.object({ part: z.literal("check"), key: id, before: z.literal(true).nullable(), after: z.literal(true).nullable() }),
  z.object({ part: z.literal("look"), key: z.literal("look"), before: WorldLook.nullable(), after: WorldLook.nullable() }),
  z.object({ part: z.literal("brief"), key: z.literal("brief"), before: VibeBrief.nullable(), after: VibeBrief.nullable() }),
  z.object({ part: z.literal("link"), key: z.string().regex(LINK_NAME), before: LinkType.omit({ name: true }).nullable(), after: LinkType.omit({ name: true }).nullable() }),
]);

export type StateChange = z.infer<typeof StateChange>;

const SingleBody = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("entity.add"),
    entityId: id,
    entityKind: z.enum(ENTITY_KINDS),
    name,
    description: z.string().trim().max(DESCRIPTION_MAX),
    aliases: z.array(name),
    /** Division addresses where the entity was found. Common-noun aliases only count there. */
    sourceDivisions: z.array(z.string().min(1)),
  }),
  z.object({ kind: z.literal("entity.alias.add"), entityId: id, alias: name }),
  z.object({ kind: z.literal("entity.alias.remove"), entityId: id, alias: name }),
  z.object({ kind: z.literal("entity.rename"), entityId: id, name }),
  z.object({ kind: z.literal("entity.describe"), entityId: id, description: z.string().trim().max(DESCRIPTION_MAX) }),
  z.object({ kind: z.literal("entity.merge"), fromId: id, intoId: id }),
  /** Moves some of an entity's names to a new entity of the same kind. */
  z.object({
    kind: z.literal("entity.split"),
    fromId: id,
    newEntityId: id,
    name,
    aliases: z.array(name),
    description: z.string().trim().max(DESCRIPTION_MAX),
  }),
  z.object({ kind: z.literal("entity.retire"), entityId: id, reason: z.string().trim().min(1).max(DESCRIPTION_MAX) }),
  z.object({ kind: z.literal("entity.restore"), entityId: id }),
  /** The author's word that an entity's page is right as it stands ("This is them"). Undone like any edit. */
  z.object({ kind: z.literal("entity.check"), entityId: id }),
  z.object({ kind: z.literal("world.profile.set"), field: z.enum(PROFILE_FIELDS), text, passages }),
  z.object({ kind: z.literal("world.voice.set"), aspect: z.enum(VOICE_KEYS), text, passages: voicePassages }),
  z.object({ kind: z.literal("world.device.set"), deviceId: id, name, text, passages }),
  z.object({ kind: z.literal("world.device.remove"), deviceId: id }),
  z.object({ kind: z.literal("relationship.interact"), interactionId: id, ...InteractionSnapshot.shape }),
  /** Replaces an interaction whole: who, which way, where, what it shows. */
  z.object({ kind: z.literal("relationship.revise"), interactionId: id, ...InteractionSnapshot.shape }),
  z.object({ kind: z.literal("relationship.remove"), interactionId: id }),
  /** Adds link types to the world's vocabulary. A name already declared is refused. */
  z.object({ kind: z.literal("vocab.declare"), links: z.array(LinkType).min(1) }),
  z.object({ kind: z.literal("fact.state"), factId: id, ...FactSnapshot.shape }),
  /** Replaces a fact whole: also how it is retired (until) or disputed (status). */
  z.object({ kind: z.literal("fact.revise"), factId: id, ...FactSnapshot.shape }),
  z.object({ kind: z.literal("fact.remove"), factId: id }),
  z.object({ kind: z.literal("event.add"), eventId: id, ...EventSnapshot.shape }),
  z.object({ kind: z.literal("event.revise"), eventId: id, ...EventSnapshot.shape }),
  z.object({ kind: z.literal("event.remove"), eventId: id }),
  z.object({ kind: z.literal("knowledge.record"), knowledgeId: id, ...KnowledgeSnapshot.shape }),
  z.object({ kind: z.literal("knowledge.revise"), knowledgeId: id, ...KnowledgeSnapshot.shape }),
  z.object({ kind: z.literal("knowledge.remove"), knowledgeId: id }),
  z.object({ kind: z.literal("world.rule.set"), ruleId: id, ...RuleSnapshot.shape }),
  z.object({ kind: z.literal("world.rule.remove"), ruleId: id }),
  /** Sets one field of an entity's sheet; an empty text removes it. */
  z.object({ kind: z.literal("sheet.set"), entityId: id, field: z.enum(ALL_OPERATION_SHEET_FIELDS), text, passages }),
  z.object({ kind: z.literal("seat.set"), seatId: id, ...SeatSnapshot.shape }),
  z.object({ kind: z.literal("seat.remove"), seatId: id }),
  z.object({ kind: z.literal("tension.set"), tensionId: id, ...TensionSnapshot.shape }),
  z.object({ kind: z.literal("tension.remove"), tensionId: id }),
  /** The earlier events an event depends on: if a story prevents one of them, this one cannot happen as told. */
  z.object({ kind: z.literal("event.depend"), eventId: id, on: z.array(id).max(PARTICIPANTS_MAX) }),
  z.object({ kind: z.literal("world.invariant.set"), invariantId: id, ...InvariantSnapshot.shape }),
  z.object({ kind: z.literal("world.invariant.remove"), invariantId: id }),
  /** Native situations (I2): written "proposed" by the builder, then revised whole (to approve, hide or edit one) or removed. */
  z.object({ kind: z.literal("situation.add"), situationId: id, ...SituationSnapshot.shape }),
  z.object({ kind: z.literal("situation.revise"), situationId: id, ...SituationSnapshot.shape }),
  z.object({ kind: z.literal("situation.remove"), situationId: id }),
  /** Story seeds (I3), the same way. */
  z.object({ kind: z.literal("seed.add"), seedId: id, ...SeedSnapshot.shape }),
  z.object({ kind: z.literal("seed.revise"), seedId: id, ...SeedSnapshot.shape }),
  z.object({ kind: z.literal("seed.remove"), seedId: id }),
  /** The judged standing of a directed pair (I5): sets or replaces it whole; remove takes it back to the latest word of the moments. */
  z.object({ kind: z.literal("standing.set"), ...PairStanding.shape }),
  z.object({ kind: z.literal("standing.remove"), fromId: id, towardId: id }),
  /**
   * A disguise: `personaId` is a character another (`wearerId`) plays. Facts about the persona are facts about the wearer;
   * feelings stay with the persona, so whoever loved the disguise is not said to love the one wearing it. Null ends it.
   */
  z.object({ kind: z.literal("entity.persona"), personaId: id, wearerId: id.nullable() }),
  /** The look the builder chose for the world: checked for contrast and fonts, versioned and published with it. */
  z.object({ kind: z.literal("look.set"), ...WorldLook.shape }),
  /** The whole kit, as the author set it (a draft taken whole, variables mixed from drafts, or edited by hand): checked by checkKit. Replaces the look the world has. Undone like look.set. */
  z.object({ kind: z.literal("kit.set"), ...WorldKit.shape }),
  /** One variable's lock: fixed, or open to the director within a range or a list of values. The world needs a look; an old look becomes a kit at its defaults. Undone like look.set. */
  z.object({ kind: z.literal("kit.lock"), path: z.string().max(40), lock: LockSchema }),
  /** The vibe brief the kit drafter reads (null takes it back). Untrusted words: scanned here and sent to a model only as data. */
  z.object({ kind: z.literal("kit.brief.set"), brief: VibeBrief.nullable() }),
  /** Replaces the world's name lists whole. Written by the names miner, which is code only; an undo does not put it back. */
  z.object({ kind: z.literal("world.names.set"), ...NameLists.shape }),
  /** Puts back what operation `seq` changed. Applies only while that state is still current. */
  z.object({ kind: z.literal("undo"), seq: z.number().int().positive(), changes: z.array(StateChange).min(1) }),
]);

/**
 * One builder decision that changes several things at once, such as accepting a fact that ends its rival: applied as one,
 * listed and undone as one.
 */
export const OperationBody = z.discriminatedUnion("kind", [
  ...SingleBody.options,
  /**
   * The world's rating, the author's word that it is ready for a story, and taking that word back. None can sit in a batch
   * or be undone: they are kept outside the pieces an undo puts back, so the log's latest of each is always what the
   * reducer holds.
   */
  z.object({ kind: z.literal("world.rating.set"), rating: z.enum(RATINGS) }),
  z.object({ kind: z.literal("world.ready") }),
  z.object({ kind: z.literal("world.unready") }),
  /**
   * The author's defaults and limits for the world, replaced whole (Engine H4), and what they decided of one title
   * (Engine H5; null clears it). Like the three above, neither sits in a batch or an undo.
   */
  z.object({ kind: z.literal("world.controls.set"), controls: WorldControls }),
  z.object({ kind: z.literal("title.desk.set"), planId: id, desk: TitleDesk.nullable() }),
  /**
   * Whether search engines may list the world's sample stories (G4), as the author chose it, with the world's eligibility generation
   * (migration 0042) at that moment. A choice whose generation has moved on no longer holds (src/world/ready.ts). Like the three above,
   * it sits in no batch and no undo, and it changes nothing a story reads (NOT_CONTENT in this module).
   */
  z.object({ kind: z.literal("world.discovery.set"), listed: z.boolean(), generation: z.number().int().nonnegative() }),
  /** Changes the world's live display name, not the material already prepared stories read. */
  z.object({ kind: z.literal("world.rename"), from: z.string(), to: name }),
  /** Records that a world.rename was undone; the name itself lives on the world row. */
  z.object({ kind: z.literal("world.rename.undo"), seq: z.number().int().positive() }),
  /**
   * Publishes the world as it stands: stories begun from now pin to this operation's seq (pinFor in snapshot.ts). With
   * `of`, the seq of an earlier published version, it publishes that version again, which is how an author rolls back:
   * stories pin to the earlier version's seq. Like the three above it never sits in a batch, since pinFor reads the
   * operation's own kind.
   */
  z.object({ kind: z.literal("version.publish"), label: z.string().trim().min(1).max(NAME_MAX), of: z.number().int().positive().optional() }),
  z.object({ kind: z.literal("batch"), label: z.string().trim().min(1).max(DESCRIPTION_MAX), bodies: z.array(SingleBody).min(1).max(50) }),
]);

export type OperationBody = z.infer<typeof OperationBody>;
/** Any operation but a batch: what a batch holds. */
export type SingleOperationBody = z.infer<typeof SingleBody>;

export interface Operation {
  id: string;
  seq: number;
  body: OperationBody;
  layer: "extracted" | "curator";
  actor: string;
  proposalId: string | null;
}
