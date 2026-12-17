// The Ready page's defaults and limits form (controls-form.tsx), read back as the world's controls (src/world/operations.ts
// WorldControls). Not a server-action file: the action (ready-actions.ts saveControls) and the form share these.
import { z } from "zod";
import { HOUSE_PACK_IDS } from "@/lib/published-looks";
import { latestPacks, listPacks } from "@/src/packs";
import { CAST_DEFAULTS, PRESENCES } from "@/src/story/cast-policy";
import { CANONS, TONES } from "@/src/story/terms";
import { CANON_FIRMNESS, INTENTION_ACTS_MAX, INTENTION_PACES, LIMIT_RULES, LIMITS_MAX, WorldControls } from "@/src/world/operations";

/** The most rows of "one by one" settings the form shows, which is as many as it reads. */
export const CONTROL_ROWS = LIMITS_MAX;

/** The packs an author may allow or leave out, by id: genres, the author packs that are a voice of their own, and the looks. */
export const PACK_CHOICES = {
  genre: () => latestPacks("genre").map((p) => ({ id: p.id, label: p.label })),
  author: () => listPacks("author").flatMap((p) => (p.source === "pack" ? [{ id: p.id, label: p.label }] : [])),
  look: () => listPacks("look").flatMap((p) => (HOUSE_PACK_IDS.has(p.id) ? [] : [{ id: p.id, label: p.label }])),
} as const;

const pick = <T extends readonly [string, ...string[]]>(values: T, form: FormData, name: string) => {
  const value = String(form.get(name) ?? "");
  return value ? z.enum(values).parse(value) : undefined;
};

/** The pack ids the form checked, as the author's list: nothing when every pack is checked (no restriction), and only ids that are packs. */
const checked = (form: FormData, name: string, kind: keyof typeof PACK_CHOICES) => {
  const all = PACK_CHOICES[kind]().map((p) => p.id);
  const chosen = [...new Set(form.getAll(name).map(String))].filter((id) => all.includes(id));
  return chosen.length === all.length ? [] : chosen;
};

/** One-by-one rows: a person and what is set for them; a row with either blank says nothing. */
const rows = <V extends string>(form: FormData, person: string, value: string, allowed: readonly [V, ...V[]]) =>
  Array.from({ length: CONTROL_ROWS }, (_, i) => [String(form.get(`${person}${i}`) ?? ""), String(form.get(`${value}${i}`) ?? "")] as const).flatMap(([who, what]) =>
    who && what ? [{ entityId: who, what: z.enum(allowed).parse(what) }] : [],
  );

/** What the form says of the author's intentions: their words, and a note and a pace for each act the form has a row for; nothing when the words are blank. */
function intentionsFromForm(form: FormData): WorldControls["intentions"] {
  const text = String(form.get("intentions") ?? "").trim();
  if (!text) return undefined;
  const acts = Array.from({ length: INTENTION_ACTS_MAX }, (_, i) => ({ act: i + 1, note: String(form.get(`intentionNote${i}`) ?? "").trim(), pace: pick(INTENTION_PACES, form, `intentionPace${i}`) })).filter((n) => n.note || n.pace);
  return { text, ...(acts.length ? { acts } : {}) };
}

/** What the form says, as the world's controls. Throws a ZodError for a value that is not one of the choices. */
export function controlsFromForm(form: FormData): WorldControls {
  const limits = rows(form, "limitWho", "limitRule", LIMIT_RULES).map(({ entityId, what }) => ({ entityId, rule: what }));
  const presence = Object.fromEntries(rows(form, "presenceWho", "presenceHow", PRESENCES).map(({ entityId, what }) => [entityId, what]));
  const lead = pick(CAST_DEFAULTS, form, "castDefault");
  return WorldControls.parse({
    genres: checked(form, "genre", "genre"),
    tone: pick(TONES, form, "tone"),
    canon: pick(CANONS, form, "canon"),
    firmness: pick(CANON_FIRMNESS, form, "firmness"),
    limits: [...new Map(limits.map((l) => [`${l.entityId}:${l.rule}`, l])).values()],
    cast: lead || Object.keys(presence).length ? { default: lead ?? "leads-present", presence } : undefined,
    authors: checked(form, "author", "author"),
    looks: checked(form, "look", "look"),
    approval: form.get("approval") === "on",
    intentions: intentionsFromForm(form),
  });
}
