// Drafted looks, one file per world beside the published look records: lib/look-drafts/<world>.json.
// Each candidate is a look record as the editor copies it, with the model's rationale.
// sources.json beside them names each world's source book by work slug.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { WORLDS, type WorldId } from "@/lib/catalogue";
import { checkLook, type Look } from "@/lib/look";

export const DRAFTS_DIR = path.join(process.cwd(), "lib", "look-drafts");

const DraftFile = z.object({
  world: z.string(),
  builderWorldId: z.string(),
  runId: z.string(),
  drafted: z.string(),
  steer: z.string().nullable(),
  costUsd: z.number(),
  candidates: z.array(z.object({ look: z.unknown(), rationale: z.string(), repaired: z.boolean() })),
  dropped: z.array(z.object({ name: z.string(), problems: z.array(z.string()) })),
});

export type Drafted = { look: Look; rationale: string; repaired: boolean };
export type LookDrafts = Omit<z.infer<typeof DraftFile>, "candidates"> & { candidates: Drafted[] };

export function isWorldId(id: string): id is WorldId {
  return Object.hasOwn(WORLDS, id);
}

function fileFor(world: WorldId) {
  if (!isWorldId(world)) throw new Error(`Unknown world ${world}`);
  return path.join(DRAFTS_DIR, `${world}.json`);
}

/** Drafts as stored, from a file or a build job's report. A candidate that fails the floor is never returned, even if what was stored was edited by hand. */
export function parseLookDrafts(stored: unknown): LookDrafts {
  const file = DraftFile.parse(stored);
  const candidates = file.candidates.flatMap((c) => {
    const { look, problems } = checkLook(c.look);
    return look && !problems.length ? [{ look, rationale: c.rationale, repaired: c.repaired }] : [];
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
