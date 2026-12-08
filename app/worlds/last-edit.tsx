import { sql } from "kysely";
import { viewerDb } from "@/src/viewer/queries";
import { describeOperation } from "@/src/world/describe";
import type { OperationBody } from "@/src/world/operations";
import { ActionForm } from "./edit-form";
import s from "./viewer.module.css";

/**
 * The line an edit leaves when the form that made it is gone from the page (a merge, a retirement, an accepted
 * proposal): what changed, and Undo while it can still be undone.
 */
export async function LastEdit({ worldId, seq }: { worldId: string; seq: string | undefined }) {
  if (!seq || !/^\d{1,9}$/.test(seq)) return null;
  const db = viewerDb();
  const op = await db
    .selectFrom("operation")
    .select(["payload", "layer"])
    .where("world_id", "=", worldId)
    .where("seq", "=", seq)
    .executeTakeFirst();
  if (!op || op.layer !== "curator") return null;
  const undone = await db
    .selectFrom("operation")
    .select("seq")
    .where("world_id", "=", worldId)
    .where("kind", "=", "undo")
    .where(sql<string>`payload->>'seq'`, "=", seq)
    .executeTakeFirst();
  const names = Object.fromEntries(
    (await db.selectFrom("entity").select(["id", "name"]).where("world_id", "=", worldId).execute()).map((e) => [e.id, e.name]),
  );
  const message = describeOperation(op.payload as OperationBody, names);
  return (
    <ActionForm key={seq} fields={{ worldId, seq }} className={s.lastEdit}>
      <p>
        {message}.{" "}
        {undone ? (
          <span className={s.meta}>Undone.</span>
        ) : (
          <button type="submit" name="intent" value="undo" className={s.textButton}>
            Undo
          </button>
        )}
      </p>
    </ActionForm>
  );
}
