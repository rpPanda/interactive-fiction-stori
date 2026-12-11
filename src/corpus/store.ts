import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { divisionAddress, paragraphAddress, parseBook, sha256, type IngestReport } from "./parse";

export interface IngestRequest {
  raw: string;
  slug?: string;
  rightsBasis: "public_domain_us" | "uploader_confirmed";
  sourceUrl?: string;
  /** How to read the file; plain text when absent. */
  format?: "text" | "markdown";
  /** What the person who brought the book in confirmed, used in place of what the file says. */
  title?: string;
  author?: string | null;
  /** The account the book belongs to. Absent for scripts and the corpus, which leave it with nobody (admin only). */
  ownerId?: string | null;
  /** The signed-in author who answered the rights question, when there is one; the time of the answer is now. */
  rightsConfirmedBy?: string | null;
}

export type IngestOutcome =
  | { status: "created"; workId: string; slug: string; report: IngestReport }
  | { status: "unchanged"; workId: string; slug: string };

export function slugify(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Ingests a book file. The same file again is a no-op; a changed file under the same slug is refused until W4. */
export async function ingestBook(db: Db, request: IngestRequest): Promise<IngestOutcome> {
  const fileSha256 = sha256(request.raw);
  const parsed = parseBook(request.raw, request.format);
  const title = request.title ?? parsed.meta.title;
  const slug = request.slug ?? slugify(title ?? "untitled");

  const existing = await db.selectFrom("work").select(["id", "file_sha256", "owner_id"]).where("slug", "=", slug).executeTakeFirst();
  if (existing) {
    // With an owner named, the same file under the same slug is "unchanged" only if it is that owner's own book.
    const mine = request.ownerId === undefined || existing.owner_id === request.ownerId;
    if (existing.file_sha256 === fileSha256 && mine) return { status: "unchanged", workId: existing.id, slug };
    throw new Error(`work "${slug}" exists with a different file; re-ingesting a revised file is not supported yet`);
  }
  if (parsed.report.emptyDivisions.length) {
    throw new Error(`ingest refused: empty divisions ${parsed.report.emptyDivisions.join(", ")}`);
  }
  if (!parsed.divisions.length) throw new Error("ingest refused: no divisions found");

  const workId = randomUUID();
  const divisionIds = parsed.divisions.map(() => randomUUID());
  await db.transaction().execute(async (trx) => {
    await trx
      .insertInto("work")
      .values({
        id: workId,
        slug,
        title: title ?? slug,
        author: request.author === undefined ? parsed.meta.author : request.author,
        source_url:
          request.sourceUrl ??
          (parsed.meta.sourceId ? `https://www.gutenberg.org/ebooks/${parsed.meta.sourceId}` : null),
        file_sha256: fileSha256,
        owner_id: request.ownerId ?? null,
        rights_basis: request.rightsBasis,
        rights_confirmed_by: request.rightsConfirmedBy ?? null,
        rights_confirmed_at: request.rightsConfirmedBy ? new Date() : null,
        report: JSON.stringify(parsed.report),
      })
      .execute();
    for (const d of parsed.divisions) {
      await trx
        .insertInto("division")
        .values({
          id: divisionIds[d.index],
          work_id: workId,
          parent_id: d.parentIndex === null ? null : divisionIds[d.parentIndex],
          level: d.level,
          ordinal: d.ordinal,
          position: d.index,
          label: d.label,
          title: d.title,
          address: divisionAddress(slug, d),
          sha256: d.sha256,
        })
        .execute();
    }
    const rows = parsed.blocks.map((b) => ({
      id: randomUUID(),
      work_id: workId,
      division_id: b.divisionIndex === null ? null : divisionIds[b.divisionIndex],
      position: b.position,
      kind: b.kind,
      address:
        b.paragraph !== null && b.divisionIndex !== null
          ? paragraphAddress(slug, parsed.divisions[b.divisionIndex], b.paragraph)
          : null,
      text: b.text,
      sha256: b.sha256,
      scan_flags: b.scanFlags,
    }));
    for (let i = 0; i < rows.length; i += 500) {
      await trx.insertInto("block").values(rows.slice(i, i + 500)).execute();
    }
  });
  return { status: "created", workId, slug, report: parsed.report };
}
