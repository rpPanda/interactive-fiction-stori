// Editing a kit as data: reading and setting a variable by its path, taking a whole group from a draft, and turning what
// the author changed into the world's operations. Pure and client-safe; every result still goes through checkKit.
import { VARIABLES, type Kit, type Lock } from "@/lib/kit";
import type { OperationBody } from "@/src/world/operations";
import type { GroupKey } from "./variables";

type Tree = Record<string, unknown>;

/** A value as JSON with its keys in order, to compare two kits whatever order their fields were written in. */
const same = (a: unknown): string =>
  JSON.stringify(a, (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([x], [y]) => (x < y ? -1 : 1))) : value,
  );

/** Whether two kits are the same, whatever order their fields were written in. */
export const sameKit = (a: Kit, b: Kit): boolean => same(a) === same(b);

/** The kit as it reads at night: the night inks and blend where the day's are. A kit with no night variant reads as it is. */
export function nightOf(kit: Kit): Kit {
  return kit.night ? { ...kit, colors: kit.night.colors, plate: { ...kit.plate, blend: kit.night.blend } } : kit;
}

/** The value at a dotted path of a kit ("motion.tempo"), or undefined. */
export const getAt = (kit: Kit, path: string): unknown => path.split(".").reduce<unknown>((at, key) => (at as Tree | undefined)?.[key], kit);

/** A copy of the kit with the value at a dotted path replaced. */
export function setAt(kit: Kit, path: string, value: unknown): Kit {
  const next = structuredClone(kit) as Tree;
  const keys = path.split(".");
  let at = next;
  for (const key of keys.slice(0, -1)) at = at[key] as Tree;
  at[keys[keys.length - 1]] = value;
  return next as unknown as Kit;
}

/**
 * What a group's panel holds beyond its variables: today's inks and faces and the art direction are not variables a lock
 * can open (the director never moves them), but the author sets them in the panel they belong to.
 */
export const GROUP_FIELDS: Partial<Record<GroupKey, string[]>> = {
  paper: ["colors", "night"],
  type: ["heading.family", "heading.weight", "body.family"],
  pictures: ["plate.direction"],
};

/** The kit with every variable and field of one group taken from another kit (a draft): the author mixing groups across drafts. Their locks stay as they set them. */
export function takeGroup(kit: Kit, from: Kit, group: GroupKey): Kit {
  const paths = [...VARIABLES.filter((v) => v.group === group).map((v) => v.path), ...(GROUP_FIELDS[group] ?? [])];
  return paths.reduce((acc, path) => setAt(acc, path, structuredClone(getAt(from, path))), kit);
}

/** The kit's values without its locks, to tell an edit of values from an edit of locks. */
const valuesOf = (kit: Kit) => same({ ...kit, locks: undefined });

/**
 * The operations an editor's save is: when only locks changed, one `kit.lock` for each (in a batch when there are several);
 * otherwise the whole kit as `kit.set`. Null when nothing changed.
 */
export function savedAs(saved: Kit, edited: Kit, source: string): OperationBody | null {
  if (sameKit(saved, edited)) return null;
  if (valuesOf(saved) !== valuesOf(edited)) return { kind: "kit.set", kit: edited, source };
  const paths = [...new Set([...Object.keys(saved.locks), ...Object.keys(edited.locks)])].filter(
    (p) => same(saved.locks[p] ?? "fixed") !== same(edited.locks[p] ?? "fixed"),
  );
  const bodies = paths.map((path) => ({ kind: "kit.lock" as const, path, lock: (edited.locks[path] ?? "fixed") as Lock }));
  return bodies.length === 1 ? bodies[0] : { kind: "batch", label: `Changed ${bodies.length} locks in the kit`, bodies };
}

/** Whether a save changed what the world's pictures are drawn from: the art direction or the image style. */
export const artChanged = (before: Kit, after: Kit): boolean => before.plate.direction !== after.plate.direction || before.pictures.style !== after.pictures.style;
