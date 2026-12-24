import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { authorizeWork, requireWorld } from "@/src/auth/access";
import { sourcesOf } from "@/src/world/passage-index";
import { UUID, viewerDb } from "@/src/viewer/queries";
import { setSourceIndexing } from "../../passage-index-actions";
import { Masthead } from "../../room";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "Sources for semantic search" };
export const instant = false;

type Props = { params: Promise<{ worldId: string }> };

export default async function SourcesPage({ params }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "edit");
  // Allowing is the book's owner's alone; the superadmin may only revoke. Each button is shown only to the one who may press it.
  const sources = await Promise.all(
    (await sourcesOf(db, worldId)).map(async (src) => {
      const verdict = await authorizeWork(src.id, "edit", db);
      return { ...src, mayRevoke: verdict.ok, mayAllow: verdict.ok && verdict.reader?.id === src.ownerId };
    }),
  );

  return (
    <>
      <Masthead world={world} />
      <main id="main" className={`${s.page} ${s.measure}`}>
        <div>
          <h1 className={s.title}>Semantic search sources</h1>
          <p className={s.lede}>Searching by meaning, not only by words, needs a book&rsquo;s paragraphs sent to OpenAI. Here each book is allowed or not, on its own.</p>
        </div>

        <section id="disclosure" className={s.section} aria-labelledby="disclosure-heading">
          <h2 id="disclosure-heading" className={s.heading}>What allowing a book does</h2>
          <ul className={s.list}>
            <li>Only the book&rsquo;s owner can allow it. The superadmin can revoke it.</li>
            <li>Allowing a book lets its paragraphs be sent to OpenAI, to be turned into vectors, when the site&rsquo;s indexing runs. The site&rsquo;s OpenAI key pays, within $5 across all books and the site&rsquo;s monthly cap. OpenAI receives the text; this site does not control how OpenAI keeps it.</li>
            <li>The vectors are kept in this site&rsquo;s database. No search uses them yet: searches do not send queries to OpenAI, so nothing a reader asks is sent, and the vectors are unused until that is decided.</li>
            <li>Revoking deletes the book&rsquo;s vectors. It cannot recall text already sent to OpenAI. It waits, up to about a minute, for a request already being sent to finish, then deletes what that request returned. A request in flight when an index run stops still counts against the $5.</li>
            <li>If a request fails, indexing of that book stops until the site&rsquo;s operator restarts it. That sends one more request; a further failure stops it again.</li>
            <li>Searches match words only, and nothing on this page changes that yet.</li>
          </ul>
        </section>

        {sources.length ? (
          sources.map((src) => (
            <section key={src.id} className={s.section} aria-labelledby={`source-${src.id}`}>
              <h2 id={`source-${src.id}`} className={s.heading}>
                {src.title}
              </h2>
              <p className={s.meta}>
                {src.allowed
                  ? `Allowed. ${src.indexed} of ${src.paragraphs} paragraphs are indexed so far.`
                  : "Not allowed. Searches match words only, and nothing from this book is sent."}
              </p>
              {src.allowed ? (
                src.mayRevoke ? (
                  <details className={s.details}>
                    <summary>Revoke and delete its vectors</summary>
                    <form action={setSourceIndexing.bind(null, src.id, false)}>
                      <p className={s.meta}>Its vectors are deleted. Text already sent to OpenAI cannot be recalled.</p>
                      <button type="submit" className={s.button} aria-describedby="disclosure">
                        Revoke it
                      </button>
                    </form>
                  </details>
                ) : null
              ) : src.mayAllow ? (
                <form action={setSourceIndexing.bind(null, src.id, true)}>
                  <button type="submit" className={s.link} aria-describedby="disclosure">
                    Allow semantic search of this book
                  </button>
                </form>
              ) : (
                <p className={s.meta}>Only the book&rsquo;s owner can allow it.</p>
              )}
            </section>
          ))
        ) : (
          <p className={s.meta}>This world has no books yet.</p>
        )}
      </main>
    </>
  );
}
