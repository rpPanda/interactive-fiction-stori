// W3's derived material as the viewer reads it: sheets, entry seats, tensions, dependencies, invariants. Server code only.
import type { Db } from "@/src/db";
import type { InvariantSnapshot, SeatSnapshot, SheetSnapshot, TensionSnapshot } from "@/src/world/operations";

export async function getDerived(db: Db, worldId: string) {
  const row = await db.selectFrom("world_derived").selectAll().where("world_id", "=", worldId).executeTakeFirst();
  const storedSheets = (row?.sheets ?? {}) as unknown as Record<string, SheetSnapshot>;
  const sheets = Object.fromEntries(
    Object.entries(storedSheets).map(([id, sheet]) => [id, Object.fromEntries(Object.entries(sheet).filter(([field]) => field !== "samples"))]),
  );
  const seats = (row?.seats ?? {}) as unknown as Record<string, SeatSnapshot>;
  const tensions = (row?.tensions ?? {}) as unknown as Record<string, TensionSnapshot>;
  const dependencies = (row?.dependencies ?? {}) as unknown as Record<string, string[]>;
  const invariants = (row?.invariants ?? {}) as unknown as Record<string, InvariantSnapshot>;
  const ids = [...new Set([...Object.values(seats).flatMap((s) => s.meets), ...Object.values(tensions).flatMap((t) => t.parties)])];
  const names = new Map(
    ids.length ? (await db.selectFrom("entity").select(["id", "name"]).where("world_id", "=", worldId).where("id", "in", ids).execute()).map((e) => [e.id, e.name]) : [],
  );
  const parts = [...new Set([...Object.values(seats).map((s) => s.at), ...Object.values(tensions).map((t) => t.from)])];
  const labels = new Map(parts.length ? (await db.selectFrom("division").select(["address", "label"]).where("address", "in", parts).execute()).map((d) => [d.address, d.label]) : []);
  const addresses = [...new Set([...Object.values(seats), ...Object.values(tensions), ...Object.values(invariants), ...Object.values(sheets).flatMap((s) => Object.values(s))].flatMap((r) => r.passages))];
  const blocks = addresses.length ? await db.selectFrom("block").select(["address", "text"]).where("address", "in", addresses).execute() : [];
  return { sheets, seats, tensions, dependencies, invariants, names, labels, texts: new Map(blocks.map((b) => [b.address!, b.text])) };
}
