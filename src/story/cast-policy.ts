// What a reader may ask of a story's cast and its way in (plan/book-engine/d-cast-and-canon.md, D1 and D3): how present
// the world's leading people are, how present each person is, and which entry seat the story begins from. Pure data, so
// the settings, the edition page and the checks all read one definition.
import { z } from "zod";

/** Where the world's leading characters (its most named) stand when the reader says nothing of them one by one. */
export const CAST_DEFAULTS = ["leads-present", "leads-central", "leads-absent"] as const;
export type CastDefault = (typeof CAST_DEFAULTS)[number];

/** How present one person is: on stage in at least half the chapters, in at most one, behind the story, or not in the book. */
export const PRESENCES = ["featured", "cameo", "background", "absent"] as const;
export type Presence = (typeof PRESENCES)[number];

/** The most people a reader may set one by one. */
export const PRESENCE_MAX = 40;

export const CastSettings = z.object({
  default: z.enum(CAST_DEFAULTS),
  /** By world entity ID. A person not listed follows the default. */
  presence: z.record(z.string().min(1).max(80), z.enum(PRESENCES)).refine((p) => Object.keys(p).length <= PRESENCE_MAX, { message: `at most ${PRESENCE_MAX} people are set one by one` }),
});
export type CastSettings = z.infer<typeof CastSettings>;

/** A seat as settings name it: an entry point's ID in the world, or null for the story's own opening. */
export const SeatId = z.string().min(1).max(80);

export const DEFAULT_CAST: CastSettings = { default: "leads-present", presence: {} };

/** The cast policy a story is under: what the settings say, or the default for a story begun before it was asked. */
export const castPolicyOf = (settings: { cast?: CastSettings }): CastSettings => settings.cast ?? DEFAULT_CAST;

/** Whether a reader asked for anything but the default cast and the story's own opening: such a plan is made for them alone (pool.ts). */
export const isCustomCast = (settings: { cast?: CastSettings; seat?: string | null }): boolean => {
  const cast = castPolicyOf(settings);
  return cast.default !== DEFAULT_CAST.default || Object.keys(cast.presence).length > 0 || Boolean(settings.seat);
};

/** Whether the reader opted in to the world's leads in the parts a pack spares them from. */
export const optedInLeads = (cast: CastSettings): boolean => cast.default === "leads-central";

/** What the edition page offers a reader to choose from: the world's best-known people with a line each, and the seats the world has. */
export interface CastPicker {
  people: { id: string; name: string; line: string }[];
  /** `meets`: the people the seat meets, by the names the book has used by the seat's part (what tells two seats of a withheld role apart). */
  seats: { id: string; role: string; text: string; meets?: string[] }[];
}

export const NO_PICKER: CastPicker = { people: [], seats: [] };

/** The words a reader sees for each of the three ways of treating the leading people, and for each presence. */
export const CAST_DEFAULT_LABEL: Record<CastDefault, string> = { "leads-present": "As the book has them", "leads-central": "At the centre", "leads-absent": "Left out" };
export const PRESENCE_LABEL: Record<Presence, string> = { featured: "Featured", cameo: "A cameo", background: "In the background", absent: "Not in the book" };
