// Drafted looks, one file per world beside the published look records: lib/look-drafts/<world>.json.
// Each candidate is a look record (or, from the kit drafter, a whole kit) as the editor copies it, with the model's
// rationale and, for a kit, its one line of reason per group.
// sources.json beside them names each world's source book by work slug.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { WORLDS, type WorldId } from "@/lib/catalogue";
import { checkKit, type Kit } from "@/lib/kit";
import { checkLook, type Look } from "@/lib/look";
import { VibeBrief } from "@/lib/vibe";

export const DRAFTS_DIR = path.join(process.cwd(), "lib", "look-drafts");

const DraftFile = z.object({
  world: z.string(),
  builderWorldId: z.string(),
  runId: z.string(),
  drafted: z.string(),
  steer: z.string().nullable(),
  /** The vibe brief the kits were drafted from, when there was one. */
  brief: VibeBrief.nullable().optional(),
  /** Set when drafting hit its deadline or its budget and gave what it had by then. */
  stoppedBy: z.enum(["deadline", "budget"]).optional(),
  costUsd: z.number(),
  candidates: z.array(z.object({ look: z.unknown(), rationale: z.string(), reasons: z.record(z.string(), z.string()).optional(), repaired: z.boolean() })),
  dropped: z.array(z.object({ name: z.string(), problems: z.array(z.string()) })),
});

/** A candidate: a look from before kits, or a kit; `reasons` are the drafter's one line per group of a kit, keyed by group. */
export type Drafted = { look: Look | Kit; rationale: string; reasons?: Record<string, string>; repaired: boolean };
export type LookDrafts = Omit<z.infer<typeof DraftFile>, "candidates"> & { candidates: Drafted[] };

export function isWorldId(id: string): id is WorldId {
  return Object.hasOwn(WORLDS, id);
}

function fileFor(world: WorldId) {
  if (!isWorldId(world)) throw new Error(`Unknown world ${world}`);
  return path.join(DRAFTS_DIR, `${world}.json`);
}

/** A stored candidate as a look or kit that passes its floor, or null. A kit is read as the kit it is, never as the look inside it. */
export function checkedCandidate(stored: unknown): Look | Kit | null {
  if (typeof stored === "object" && stored !== null && "kit" in stored) {
    const { kit, problems } = checkKit(stored);
    return kit && !problems.length ? kit : null;
  }
  const { look, problems } = checkLook(stored);
  return look && !problems.length ? look : null;
}

/** Drafts as stored, from a file or a build job's report. A candidate that fails the floor is never returned, even if what was stored was edited by hand. */
export function parseLookDrafts(stored: unknown): LookDrafts {
  const file = DraftFile.parse(stored);
  const candidates = file.candidates.flatMap((c) => {
    const look = checkedCandidate(c.look);
    return look ? [{ look, rationale: c.rationale, ...(c.reasons ? { reasons: c.reasons } : {}), repaired: c.repaired }] : [];
  });
  return { ...file, candidates };
}

/** The world's latest drafts, or null. */
export async function readLookDrafts(world: WorldId): Promise<LookDrafts | null> {
  let raw: string;
  try {
    raw = await readFile(fileFor(world), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
  return parseLookDrafts(JSON.parse(raw));
}

export async function writeLookDrafts(world: WorldId, drafts: LookDrafts) {
  const file = fileFor(world);
  await mkdir(DRAFTS_DIR, { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, `${JSON.stringify(drafts, null, 2)}\n`);
    await rename(temp, file);
  } catch (e) {
    await rm(temp, { force: true });
    throw e;
  }
}
