// One-off: pictures drawn before ratings were recorded get a sidecar saying they were drawn under their world's rating
// as it stands now, but only if the database records that the picture was drawn (a successful stage "plate" call for
// that world and place). No model call. Server code only.
import { readdir } from "node:fs/promises";
import type { Db } from "@/src/db";
import { readiness } from "@/src/world/ready";
import { isPlateId, keepRating, platesDir } from "./files";

export interface Backfill {
  written: { worldId: string; placeKey: string; rating: string }[];
  /** Pictures left without a record, and why. */
  refused: { picture: string; why: "no recorded draw" | "world has no rating" }[];
}

export async function backfillRatings(db: Db, dir = platesDir()): Promise<Backfill> {
  const out: Backfill = { written: [], refused: [] };
  const worlds = await readdir(dir).catch(() => [] as string[]);
  for (const worldId of worlds.filter(isPlateId)) {
    const { rating } = await readiness(db, worldId);
    const places = (await readdir(`${dir}/${worldId}`)).flatMap((f) => (f.endsWith(".webp") ? [f.slice(0, -5)] : [])).filter(isPlateId);
    for (const placeKey of places) {
      const picture = `${worldId}/${placeKey}`;
      const drawn = await db.selectFrom("model_call").select("id").where("stage", "=", "plate").where("unit", "=", `plate/${picture}`).where("error", "is", null).executeTakeFirst();
      if (!drawn) out.refused.push({ picture, why: "no recorded draw" });
      else if (!rating) out.refused.push({ picture, why: "world has no rating" });
      else if (await keepRating(worldId, placeKey, rating, dir, "backfilled from the world's rating when ratings were first recorded")) out.written.push({ worldId, placeKey, rating });
    }
  }
  return out;
}
