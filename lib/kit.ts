// A world's kit: today's look plus the closed vocabulary of design variables in lib/kit-vocab.ts, each with a lock that
// says whether the director may move it for a story, and an optional night variant (plan/book-engine/g-art-and-vibe.md,
// G9; plan/reading-ui-upgrade.md, UI-4). A kit holds every field of a Look at the same place, so anything that reads a
// look reads a kit unchanged; lib/look.ts's checkLook strips the rest. checkKit extends checkLook with the checks of the
// new variables. Nothing here is free CSS or markup: every field is a closed list, a bounded number, a colour, a font
// from the curated list or a short plain string.

import { z } from "zod";
import {
  ASSET_BUDGET_BYTES,
  ASSET_BYTES,
  GROUP_SHAPES,
  MAX_FONT_FILES,
  MAX_MOTION_MS,
  defaultGroups,
  motionMs,
  type Groups,
} from "./kit-vocab";
import {
  checkLook,
  CONTRAST_PAIRS,
  contrast,
  fontByFamily,
  lighterThan,
  lookFontFiles,
  LookSchema,
  MIN_CONTRAST,
  type Look,
  type Problem,
} from "./look";

export const KIT_VERSION = 1;

/** One lock per variable. Absent means fixed. */
export const LockSchema = z.union([
  z.literal("fixed"),
  /** Open to the director within these values. */
  z.strictObject({ open: z.array(z.string().max(60)).min(2).max(12) }),
  /** Open to the director within this range. */
  z.strictObject({ open: z.tuple([z.number(), z.number()]) }),
]);
export type Lock = z.infer<typeof LockSchema>;

/** The look at night: the inks and how a plate meets a dark page. The same floor holds. */
export const NightSchema = z.strictObject({
  colors: LookSchema.shape.colors,
  blend: LookSchema.shape.plate.shape.blend,
});

export const KitSchema = z.strictObject({
  kit: z.literal(KIT_VERSION),
  ...LookSchema.shape,
  ...GROUP_SHAPES,
  night: NightSchema.optional(),
  locks: z.record(z.string().max(40), LockSchema).default({}),
});

export type Kit = z.infer<typeof KitSchema>;

/** What a world's log records: a kit, or a look from before kits. */
export const LookOrKit = z.union([
  KitSchema,
  z
    .custom<object>((value) => typeof value === "object" && value !== null && !("kit" in value))
    .pipe(LookSchema),
]);
export type LookOrKit = Kit | Look;

export const isKit = (look: LookOrKit): look is Kit => "kit" in look;

/** An old look as a kit: every new variable at its default, which is today's page; every lock fixed; no night variant. Pure. */
export function kitFromLook(look: Look): Kit {
  const { name, colors, heading, body, marks, plate, cover } = look;
  return { kit: KIT_VERSION, name, colors, heading, body, marks, plate, ...(cover ? { cover } : {}), ...defaultGroups(), locks: {} };
}

/** The fields of a Look inside a kit, for whatever still reads only a Look. */
export function lookOfKit(kit: Kit): Look {
  const { name, colors, heading, body, marks, plate, cover } = kit;
  return { name, colors, heading, body, marks, plate, ...(cover ? { cover } : {}) };
}

/** A stored look or kit as a kit, or null when it is neither. An old look gets the defaults. */
export function kitOf(input: unknown): Kit | null {
  const kit = KitSchema.safeParse(input);
  if (kit.success) return kit.data;
  if (typeof input === "object" && input !== null && "kit" in input) return null;
  const look = LookSchema.safeParse(input);
  return look.success ? kitFromLook(look.data) : null;
}

/** The kit's strings that are text to read (not a list's value), for the world's text checks. */
export const kitTexts = (kit: Kit): string[] => [kit.name, kit.plate.direction, kit.words.journal, kit.words.continue, kit.words.end, ...[kit.cover?.invitation, kit.cover?.stamps?.emblem.of, kit.cover?.stamps?.companion.of].filter((t) => t !== undefined)];

// The variables, read from the schemas so the vocabulary has one source.

export type Variable = { path: string; group: keyof Groups; schema: z.ZodType } & (
  | { kind: "choice"; values: readonly string[] }
  | { kind: "range"; min: number; max: number; int: boolean }
  | { kind: "words"; max: number }
);

/** The image style names a pack, and so a model and its price: the author or the house sets it, never the director. */
const NOT_LOCKABLE = new Set(["pictures.style"]);

function variableOf(path: string, group: keyof Groups, schema: z.ZodType): Variable | null {
  if (schema instanceof z.ZodEnum) return { path, group, schema, kind: "choice", values: schema.options.map(String) };
  if (schema instanceof z.ZodNumber) return { path, group, schema, kind: "range", min: schema.minValue ?? -Infinity, max: schema.maxValue ?? Infinity, int: schema.isInt };
  if (schema instanceof z.ZodString && schema.maxLength !== null) return { path, group, schema, kind: "words", max: schema.maxLength };
  return null;
}

const look = LookSchema.shape;
const LOOK_VARIABLES: [string, keyof Groups, z.ZodType][] = [
  ["heading.tracking", "type", look.heading.shape.tracking],
  ["body.size", "type", look.body.shape.size],
  ["body.leading", "type", look.body.shape.leading],
  ["body.measure", "type", look.body.shape.measure],
  ["marks.choice", "choices", look.marks.shape.choice],
  ["marks.close", "breaks", look.marks.shape.close],
  ["marks.plateFrame", "pictures", look.marks.shape.plateFrame],
  ["plate.blend", "pictures", look.plate.shape.blend],
];

/** Every variable a lock can open, in the order of the plan's G9 table: today's, then each group's new ones. */
export const VARIABLES: readonly Variable[] = [
  ...LOOK_VARIABLES.map(([path, group, schema]) => variableOf(path, group, schema)),
  ...Object.entries(GROUP_SHAPES).flatMap(([group, shape]) =>
    Object.entries(shape.shape).map(([key, schema]) => (NOT_LOCKABLE.has(`${group}.${key}`) ? null : variableOf(`${group}.${key}`, group as keyof Groups, schema as z.ZodType))),
  ),
].filter((v): v is Variable => v !== null);

const VARIABLE = new Map(VARIABLES.map((v) => [v.path, v]));

const valueAt = (kit: Kit, path: string): unknown => path.split(".").reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], kit);

export const lockOf = (kit: Pick<Kit, "locks">, path: string): Lock => kit.locks[path] ?? "fixed";

/** Whether the director may set this variable to this value for a story: only when its lock is open and the value lies within it. */
export function directorMay(kit: Kit, path: string, value: unknown): boolean {
  const lock = lockOf(kit, path);
  const variable = VARIABLE.get(path);
  if (lock === "fixed" || !variable || !variable.schema.safeParse(value).success) return false;
  const open: readonly (string | number)[] = lock.open;
  if (variable.kind === "range") return typeof value === "number" && typeof open[0] === "number" && value >= open[0] && value <= (open[1] as number);
  return typeof value === "string" && open.includes(value);
}

/** The textures and ornaments a kit uses, each by the size it must stay under. */
export function kitAssets(kit: Kit): { id: string; bytes: number }[] {
  const ids = new Set<string>();
  if (kit.paper.texture !== "none") ids.add(`texture:${kit.paper.texture}`);
  for (const mark of [kit.breaks.scene, kit.breaks.close]) if (["fleuron", "asterism", "dots"].includes(mark)) ids.add(`ornament:${mark}`);
  if (kit.openings.headpiece === "ornament") ids.add("ornament:headpiece");
  if (kit.openings.number === "ornamental") ids.add("ornament:numerals");
  if (["manicule", "seal", "tab"].includes(kit.choices.mark)) ids.add(`ornament:${kit.choices.mark}`);
  return [...ids].map((id) => ({ id, bytes: ASSET_BYTES[id] }));
}

function checkLock(kit: Kit, path: string, lock: Lock): Problem[] {
  const field = `locks.${path}`;
  const variable = VARIABLE.get(path);
  if (!variable) return [{ field, message: `${path} is not a variable a lock can open.` }];
  if (lock === "fixed") return [];
  const open: readonly (string | number)[] = lock.open;
  const current = valueAt(kit, path);
  if (variable.kind === "range") {
    const [min, max] = open;
    if (typeof min !== "number" || typeof max !== "number") return [{ field, message: `${path} is a range; open it as [least, most].` }];
    if (!(min < max)) return [{ field, message: `${path}: the open range runs from less to more.` }];
    if (min < variable.min || max > variable.max) return [{ field, message: `${path}: the open range ${min} to ${max} is outside the variable's own, ${variable.min} to ${variable.max}.` }];
    if (typeof current === "number" && (current < min || current > max)) return [{ field, message: `${path} is ${current}, outside its own open range ${min} to ${max}.` }];
    return [];
  }
  const problems: Problem[] = [];
  const values = open.filter((v): v is string => typeof v === "string");
  if (values.length !== open.length) return [{ field, message: `${path} takes a list of values to open it to.` }];
  if (new Set(values).size !== values.length) problems.push({ field, message: `${path}: a value is listed twice.` });
  for (const value of values) {
    const parsed = variable.schema.safeParse(value);
    if (!parsed.success) problems.push({ field, message: `${path}: "${value}" is not open to it: ${parsed.error.issues[0].message}.` });
  }
  if (typeof current === "string" && !values.includes(current)) problems.push({ field, message: `${path} is "${current}", which its own open list leaves out.` });
  return problems;
}

/**
 * The floor held by kits already in the log: everything checkLook holds for the day inks, bands and fonts, plus the same ink floor for the night
 * variant, at most MAX_FONT_FILES font files on first load, motion within bounds at the kit's tempo, the textures and
 * ornaments within the asset budget, and locks that name real variables and open them only within their vocabulary.
 * The words of the page are already checked by the schema: short, plain, and never one of a score, risk or verdict.
 * A kit with problems is not published.
 */
export function checkKit(input: unknown): { kit: Kit | null; problems: Problem[] } {
  const parsed = KitSchema.safeParse(input);
  if (!parsed.success) {
    return { kit: null, problems: parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })) };
  }
  const kit = parsed.data;
  const problems = [...checkLook(kit).problems];

  if (kit.night) {
    for (const p of CONTRAST_PAIRS) {
      const ratio = contrast(kit.night.colors[p.fg], kit.night.colors[p.bg]);
      if (ratio < MIN_CONTRAST) problems.push({ field: `night.${p.field}`, message: `At night: ${p.label.toLowerCase()} is ${ratio.toFixed(1)}:1; it needs ${MIN_CONTRAST}:1.` });
    }
  }

  const files = lookFontFiles(kit).length;
  if (files > MAX_FONT_FILES) problems.push({ field: "heading.family", message: `The faces need ${files} font files on first load; the most is ${MAX_FONT_FILES}.` });

  const motionField = { arrival: "motion.arrival", reveal: "motion.reveal", rise: "motion.tempo" };
  for (const [key, ms] of Object.entries(motionMs(kit.motion)) as [keyof typeof motionField, number][]) {
    if (ms > MAX_MOTION_MS) problems.push({ field: motionField[key], message: `The ${key} runs ${ms}ms at the ${kit.motion.tempo} tempo; the most is ${MAX_MOTION_MS}ms.` });
  }

  const assets = kitAssets(kit);
  const weight = assets.reduce((sum, a) => sum + a.bytes, 0);
  if (weight > ASSET_BUDGET_BYTES) {
    problems.push({ field: "paper.texture", message: `The textures and ornaments (${assets.map((a) => a.id).join(", ")}) weigh ${(weight / 1000).toFixed(1)} KB; the most is ${ASSET_BUDGET_BYTES / 1000} KB.` });
  }

  for (const [path, lock] of Object.entries(kit.locks)) problems.push(...checkLock(kit, path, lock));

  return { kit, problems };
}

function saveOnlyProblems(look: Look, night?: Kit["night"]): Problem[] {
  const problems: Problem[] = [];
  for (const [field, family] of [
    ["heading.family", look.heading.family],
    ["body.family", look.body.family],
  ]) {
    if (fontByFamily(family)?.retired) problems.push({ field, message: `${family} has been retired and cannot be saved in a new kit.` });
  }
  if (!lighterThan(look.colors.ground, look.colors.ink)) {
    problems.push({ field: "colors.ground", message: "By day, the page must be lighter than its ink." });
  }
  if (night && lighterThan(night.colors.ground, night.colors.ink)) {
    problems.push({ field: "night.colors.ground", message: "At night, the page must be darker than its ink." });
  }
  return problems;
}

/** A look that may be newly saved, in addition to the original floor kept for old log entries. */
export function checkLookForSave(input: unknown): { look: Look | null; problems: Problem[] } {
  const checked = checkLook(input);
  return checked.look ? { ...checked, problems: [...checked.problems, ...saveOnlyProblems(checked.look)] } : checked;
}

/** A kit that may be newly saved, in addition to the original floor kept for old log entries. */
export function checkKitForSave(input: unknown): { kit: Kit | null; problems: Problem[] } {
  const checked = checkKit(input);
  return checked.kit
    ? { ...checked, problems: [...checked.problems, ...saveOnlyProblems(checked.kit, checked.kit.night)] }
    : checked;
}
