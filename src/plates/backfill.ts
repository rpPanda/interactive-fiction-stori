// One-off: pictures drawn before ratings were recorded get a sidecar saying they were drawn under their world's rating
// as it stands now. No model call. Server code only.
import { readdir } from "node:fs/promises";
import type { Db } from "@/src/db";
import { readiness } from "@/src/world/ready";
import { isPlateId, keepRating, platesDir } from "./files";

export async function backfillRatings(db: Db, dir = platesDir()): Promise<{ written: { worldId: string; placeKey: string; rating: string }[]; skipped: string[] }> {
  const out = { written: [] as { worldId: string; placeKey: string; rating: string }[], skipped: [] as string[] };
  const worlds = await readdir(dir).catch(() => [] as string[]);
  for (const worldId of worlds.filter(isPlateId)) {
    const { rating } = await readiness(db, worldId);
    const places = (await readdir(`${dir}/${worldId}`)).flatMap((f) => (f.endsWith(".webp") ? [f.slice(0, -5)] : [])).filter(isPlateId);
    if (!rating) {
      out.skipped.push(...places.map((p) => `${worldId}/${p}`));
      continue;
    }
    for (const placeKey of places) {
      if (await keepRating(worldId, placeKey, rating, dir, "backfilled from the world's rating when ratings were first recorded")) out.written.push({ worldId, placeKey, rating });
    }
  }
  return out;
}
