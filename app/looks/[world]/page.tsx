import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Masthead } from "@/components/Masthead";
import { WORLDS, type WorldId } from "@/lib/catalogue";
import { PLACES } from "@/lib/reading-text";
import { requireSuperadmin } from "@/src/auth/access";
import { currentLook } from "@/src/looks/current";
import { plateContext } from "@/src/looks/preview";
import { readLookDrafts } from "@/src/looks/store";
import { editingEnabled } from "@/src/world/edits";
import { LookEditor } from "./LookEditor";
import styles from "./looks.module.css";
import "@/lib/font-faces.css";

// The whole page depends on the world, and every world is prerendered, so navigation may wait for it.
export const instant = false;

const SAMPLE_TITLE: Record<WorldId, string> = { holmes: "lamplighters-ledger", austen: "winter-engagement" };

function worldOf(id: string) {
  return id in WORLDS ? (id as WorldId) : null;
}

export function generateStaticParams() {
  return Object.keys(WORLDS).map((world) => ({ world }));
}

export async function generateMetadata({ params }: PageProps<"/looks/[world]">): Promise<Metadata> {
  const world = worldOf((await params).world);
  return { title: world ? `The look of ${WORLDS[world].name}` : "Not found" };
}

export default async function LookPage({ params }: PageProps<"/looks/[world]">) {
  const world = worldOf((await params).world);
  if (!world) notFound();
  return (
    <Suspense fallback={<main className={styles.layout} />}>
      <Editor world={world} />
    </Suspense>
  );
}

/** Drafted looks are files a drafting run rewrites, and the world's logged look is in the database, so both are read per request. */
async function Editor({ world }: { world: WorldId }) {
  await connection();
  // The look editor writes server files and drafts on the site's model keys: the owner's alone.
  await requireSuperadmin();
  const [drafts, published, context] = await Promise.all([readLookDrafts(world), currentLook(world), plateContext(world)]);
  return (
    <>
      <Masthead
        aside={
          <Link href="/" className="textlink">
            Tonight’s titles
          </Link>
        }
      >
        <span>Look editor</span>
        <span>{WORLDS[world].name}</span>
      </Masthead>
      <LookEditor
        key={world}
        world={world}
        worldName={WORLDS[world].name}
        published={published}
        sampleSlug={SAMPLE_TITLE[world]}
        plateContext={{
          rating: context.rating,
          era: context.era,
          subjects: context.subjects ?? Object.values(PLACES[world]).map((p) => ({ name: p.name, details: [p.subject] })),
          sample: !context.subjects,
        }}
        otherWorlds={(Object.keys(WORLDS) as WorldId[])
          .filter((w) => w !== world)
          .map((w) => ({ id: w, name: WORLDS[w].name }))}
        drafts={drafts ? { drafted: drafts.drafted, steer: drafts.steer, candidates: drafts.candidates, dropped: drafts.dropped.length } : null}
        canDraft={editingEnabled()}
      />
    </>
  );
}
