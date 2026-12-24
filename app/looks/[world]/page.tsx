import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Masthead } from "@/components/Masthead";
import { WORLDS } from "@/lib/catalogue";
import { PLACES } from "@/lib/reading-text";
import { currentReader } from "@/src/identity/reader";
import { whoBuilds } from "@/src/keys/reader";
import { payerFor } from "@/src/keys/run";
import { readerKeySettings } from "@/src/keys/store";
import { readerMonthSpend } from "@/src/llm/spend";
import { editorData } from "@/src/looks/author";
import { DRAFT_AUTHOR_DAILY_RUNS, DRAFT_BUDGET_USD, DRAFT_WORLD_DAILY_RUNS, draftOffer, type DraftOffer } from "@/src/looks/draft";
import { plateContextForWorld } from "@/src/looks/preview";
import { UUID, viewerDb } from "@/src/viewer/queries";
import { editingEnabled } from "@/src/world/edits";
import { KitEditor } from "./KitEditor";
import { isCatalogueWorld, authorizeKitEditor } from "./resolve";
import styles from "./looks.module.css";
import "@/lib/font-faces.css";

// The whole page depends on the world and on who is reading, and the two sample worlds are prerendered, so navigation may wait for it.
export const instant = false;

const PREVIEW_NOTE =
  "The preview is the reading page itself, set with the kit as it is now, on a sample chapter and not your world’s text: a scene break, a section told by another teller, and a letter. It draws today’s variables: inks (day and night), faces, size, leading, line length, choice marks, chapter closes, and the picture frame and blend. Every other variable is saved with the kit and shows once the page draws it.";

export function generateStaticParams() {
  return Object.keys(WORLDS).map((world) => ({ world }));
}

export async function generateMetadata({ params }: PageProps<"/looks/[world]">): Promise<Metadata> {
  const id = (await params).world;
  return { title: isCatalogueWorld(id) ? `The kit of ${WORLDS[id].name}` : "The kit of a world" };
}

export default async function LookPage({ params }: PageProps<"/looks/[world]">) {
  const id = (await params).world;
  if (!isCatalogueWorld(id) && !UUID.test(id)) notFound();
  return (
    <Suspense fallback={<main id="main" className={styles.layout} />}>
      <Editor id={id} />
    </Suspense>
  );
}

/** The kit is in the world's log and the drafts in its drafting runs, so both are read per request, by the world's author or the owner. */
async function Editor({ id }: { id: string }) {
  await connection();
  const found = await authorizeKitEditor(id);
  if (found === "unbuilt") {
    return (
      <>
        <Masthead aside={<Link href="/" className="textlink">Tonight’s titles</Link>}>
          <span>Kit editor</span>
        </Masthead>
        <main id="main" className={styles.layout}>
          <p className={styles.lede}>No world has been built from this book here yet, so there is nowhere to keep a kit.</p>
        </main>
      </>
    );
  }
  const db = viewerDb();
  const [data, context] = await Promise.all([editorData(db, found.worldId, found.baseline), plateContextForWorld(found.worldId, db)]);
  const reader = await currentReader();
  const who = await whoBuilds(db);
  const payer = await payerFor(db, who.keyOwner, { readerId: who.readerId });
  const canDraft = payer.readerPaid || Boolean(reader?.isSuperadmin);
  const draftingOffer: DraftOffer = canDraft
    ? await draftOffer(db, found.worldId, payer, { brief: data.brief })
    : { available: false, message: "Add your own model key in Settings to draft kits." };
  let keyBudget: { capUsd: number; remainingUsd: number } | null = null;
  if (payer.readerPaid && who.keyOwner) {
    const settings = await readerKeySettings(db, who.keyOwner);
    if (settings?.capUsd !== null && settings?.capUsd !== undefined) {
      const spent = await readerMonthSpend(db, who.keyOwner);
      keyBudget = { capUsd: settings.capUsd, remainingUsd: Math.max(0, settings.capUsd - spent) };
    }
  }
  const sample = found.catalogue ? Object.values(PLACES[found.catalogue]).map((p) => ({ name: p.name, details: [p.subject] })) : [];
  return (
    <>
      <Masthead
        aside={
          <Link href={`/worlds/${found.worldId}/ready`} className="textlink">
            Ready for a story
          </Link>
        }
      >
        <span>Kit editor</span>
        <span>{found.name}</span>
      </Masthead>
      <KitEditor
        key={found.worldId}
        worldId={found.worldId}
        routeId={id}
        worldName={found.name}
        saved={data.kit}
        source={data.source}
        brief={data.brief}
        drafts={data.drafts}
        draftingOffer={draftingOffer}
        draftLimits={{
          budgetUsd: DRAFT_BUDGET_USD,
          authorDailyRuns: DRAFT_AUTHOR_DAILY_RUNS,
          worldDailyRuns: DRAFT_WORLD_DAILY_RUNS,
        }}
        keyBudget={keyBudget}
        canEdit={editingEnabled()}
        plate={{ rating: context.rating, era: context.era, subjects: context.subjects ?? sample, sample: !context.subjects }}
        previewNote={PREVIEW_NOTE}
      />
    </>
  );
}
