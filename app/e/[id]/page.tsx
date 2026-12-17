import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Masthead } from "@/components/Masthead";
import { YourBooksLink } from "@/components/YourBooksLink";
import type { Paragraph } from "@/lib/story";
import { currentViewer, readableGuestEdition, readableStory } from "@/src/auth/access";
import { currentReader } from "@/src/identity/reader";
import { TAKEN_DOWN } from "@/src/publishing/messages";
import { guestEditionStatus } from "@/src/publishing/guest-editions";
import { mayTakeDown, worldOpenToOthers } from "@/src/publishing/visibility";
import { editionOf } from "@/src/story/edition";
import { editionMetadata, publicSampleForWorld } from "@/src/story/share";
import { storyDb } from "@/src/story/service";
import { worldSlug } from "@/src/story/titles";
import { viewerDb } from "@/src/viewer/queries";
import { RATING_LABEL } from "@/src/world/operations";
import { readiness } from "@/src/world/ready";
import { GuestEditionControl, Moderate, ReportForm, ShareControl } from "../forms";
import styles from "../edition.module.css";

type Props = { params: Promise<{ id: string }> };

/** An offered edition's title and brand cover, at its public address (G3); every other address gets the same generic title as before. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  return editionMetadata(storyDb(), (await params).id, { title: "An edition" });
}

export default function Edition({ params }: Props) {
  return (
    <Suspense fallback={<Masthead aside={<YourBooksLink />} />}>
      <Shared params={params} />
    </Suspense>
  );
}

/** One paragraph as the page sets it: prose, or a mark of a letter, a heading or a break. */
function Line({ p }: { p: Paragraph }) {
  if (p.kind === "break") return <hr className={styles.break} />;
  if (p.kind === "heading") return <h3 className={styles.heading}>{p.text}</h3>;
  if (p.kind === "date") return <p className={styles.date}>{p.text}</p>;
  if (p.kind === "salutation") return <p className={styles.salutation}>{p.text}</p>;
  if (p.kind === "signature") return <p className={styles.signature}>{p.text}</p>;
  return <p>{p.text}</p>;
}

async function Shared({ params }: Pick<Props, "params">) {
  await connection();
  const { id } = await params;
  const reader = await currentReader();
  const signedIn = reader?.kind === "user";
  const anonymousOwner = !signedIn && reader?.kind === "anonymous" ? await readableStory(id) : null;
  const found =
    signedIn
      ? await readableStory(id)
      : anonymousOwner?.ok && anonymousOwner.access === "owner"
        ? anonymousOwner
        : await readableGuestEdition(id);
  if (!found.ok) notFound();
  const { access, story } = found;
  const guest = access === "guest";
  const db = storyDb();
  const guestStatus = access === "guest" ? found.status : null;
  const owns = access === "owner";
  const canManage = owns && reader?.kind === "user";
  const [edition, ready, slug, viewer, ownerGuestStatus, sample] = await Promise.all([
    editionOf(db, story.id, { passive: guest }),
    guestStatus ? Promise.resolve({ rating: guestStatus.rating, readyAt: null }) : readiness(viewerDb(), story.world_id),
    guest ? Promise.resolve(null) : worldSlug(db, story.world_id),
    guest ? Promise.resolve({ readerId: null, isAdmin: false, linkKeys: [] }) : currentViewer(),
    canManage ? guestEditionStatus(db, { storyId: story.id }) : Promise.resolve(null),
    guest ? publicSampleForWorld(db, story.world_id) : Promise.resolve(null),
  ]);
  if (access === "guest" && !edition?.ending) notFound();
  const downBy = story.removed_at !== null;
  const canTakeDown = mayTakeDown(viewer, story.world, story);
  const open = worldOpenToOthers(story.world);
  const written = edition?.chapters.length ?? 0;

  return (
    <>
      {story.visibility === "public" && access === "open" ? null : <meta name="robots" content="noindex" />}
      <Masthead aside={<YourBooksLink />}>
        <span>An edition</span>
      </Masthead>
      <main className={styles.page}>
        <header className={styles.head}>
          <h1 className={styles.title}>{edition?.title ?? "An edition"}</h1>
          <p className={styles.where}>
            Set in {!guest && slug && open ? <Link href={`/w/${slug}`} className="textlink">{story.world.name}</Link> : story.world.name}
            {ready.rating ? ` · ${RATING_LABEL[ready.rating]}` : ""}
          </p>
          {edition ? (
            <p className={styles.status}>
              {edition.ending ? `${written} ${written === 1 ? "chapter" : "chapters"}. Finished.` : `Still being written: ${written} of about ${edition.target} chapters.`}
            </p>
          ) : null}
        </header>

        {downBy ? <p className={styles.status}>{owns ? TAKEN_DOWN : "This edition has been taken down."}</p> : null}

        {edition ? (
          <>
            {edition.chapters.map((c) => (
              <article key={c.number} className={styles.chapter} aria-labelledby={`c${c.number}`}>
                <h2 id={`c${c.number}`} className={styles.chapterTitle}>
                  <span className={styles.chapterNo}>{c.number}.</span> {c.title}
                </h2>
                <div className={styles.prose}>
                  {c.paragraphs.map((p) => (
                    <Line key={p.id} p={p} />
                  ))}
                </div>
                {c.turn ? (
                  <p className={styles.turn}>
                    <span>Then:</span> {c.turn}
                  </p>
                ) : null}
              </article>
            ))}
            {edition.ending ? (
              <section className={styles.ending} aria-label="How it ended">
                <p className={styles.status}>{edition.ending.line}</p>
                <div className={styles.prose}>
                  {edition.ending.epilogue.map((p) => (
                    <Line key={p.id} p={p} />
                  ))}
                </div>
              </section>
            ) : null}
          </>
        ) : (
          <p className={styles.status}>Nothing of this edition has been written yet.</p>
        )}

        <footer className={styles.foot}>
          {owns ? (
            <div className={styles.owner}>
              <p className={styles.status}>This is how others see it.</p>
              <ShareControl
                storyId={story.id}
                current={story.visibility}
                publicId={story.public_id}
                worldOpen={open && !downBy}
                title={edition?.title ?? null}
                optedIn={ownerGuestStatus?.allowed ?? false}
              />
              {canManage ? (
                <GuestEditionControl
                  storyId={story.id}
                  active={ownerGuestStatus?.allowed ?? false}
                  hasConsent={ownerGuestStatus?.hasConsent ?? false}
                  eligible={Boolean(ownerGuestStatus?.eligible && edition?.ending)}
                />
              ) : null}
            </div>
          ) : null}
          {guest ? (
            <p>
              <Link href={sample ? `/t/${sample.slug}/first` : "/"} className="button">
                {sample ? `Read a first chapter in ${sample.worldName}` : "Explore ifstori"}
              </Link>
            </p>
          ) : slug && open ? (
            <p>
              <Link href={`/w/${slug}`} className="button">
                Begin your own in this world
              </Link>
            </p>
          ) : null}
          {!owns && story.public_id ? (
            reader?.kind === "user" ? (
              <ReportForm address={story.public_id} />
            ) : (
              <Link href={`/sign-in?next=${encodeURIComponent(`/e/${story.public_id}`)}`} className="textlink">
                Sign in to report it
              </Link>
            )
          ) : null}
          {/* Moderation names the edition by its address: the story's own id is its reader's alone and never reaches another reader's page. */}
          {canTakeDown && story.public_id ? <Moderate address={story.public_id} takenDown={downBy} mayRestore={viewer.isAdmin} /> : null}
        </footer>
      </main>
    </>
  );
}
