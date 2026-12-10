// The kit a world's page is set in. Server code only.
import type { Kit } from "@/lib/kit";
import type { Db } from "@/src/db";
import { loggedKitAt } from "@/src/looks/current";
import { publishedPin } from "@/src/world/snapshot";

/**
 * The kit the world's log records, as a new story would read it (the published version; live for a world never published),
 * if it still passes the floor (checkKit for a kit, checkLook for a look); null if there is none. A version that cannot be
 * read gives the live one.
 */
export async function worldLook(db: Db, worldId: string): Promise<Kit | null> {
  const pin = await publishedPin(db, worldId);
  return loggedKitAt(db, worldId, pin).catch(() => (pin === null ? null : loggedKitAt(db, worldId, null)));
}
