import { ingestBook, type IngestOutcome, type IngestRequest } from "@/src/corpus/store";
import type { Db } from "@/src/db";

const FIXTURE_CONFIRMER = "fixture-rights";

/**
 * Marks a fixture's book as confirmed by a stand-in account, so a fixture world may be opened (the rights guard, migration 0039).
 * Real books are never confirmed this way: the rule is the app's and the database's, and this only lets a test open its own world.
 */
export async function confirmFixtureBook(db: Db, workId: string): Promise<void> {
  await db
    .insertInto("auth_user")
    .values({ id: FIXTURE_CONFIRMER, name: "fixture", email: "fixture-rights@example.com", role: "author", site_keys: false })
    .onConflict((oc) => oc.doNothing())
    .execute();
  await db.updateTable("work").set({ rights_confirmed_by: FIXTURE_CONFIRMER, rights_confirmed_at: new Date() }).where("id", "=", workId).execute();
}

/** Ingests a fixture book and confirms its rights, so a world built from it may be opened. The outcome is ingestBook's, unchanged. */
export async function ingestConfirmedBook(db: Db, request: IngestRequest): Promise<IngestOutcome> {
  const outcome = await ingestBook(db, request);
  await confirmFixtureBook(db, outcome.workId);
  return outcome;
}
