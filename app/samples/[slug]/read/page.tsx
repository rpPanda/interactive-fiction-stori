import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { preload } from "react-dom";
import { Suspense } from "react";
import { allTitles, getTitle, type Title } from "@/lib/catalogue";
import { lookFontFiles } from "@/lib/look";
import { sampleReadTitle } from "@/lib/read-title";
import { getStory, SAMPLE_PATHS } from "@/lib/reading";
import { PLACES } from "@/lib/reading-text";
import type { SampleStory } from "@/lib/story";
import { currentKit } from "@/src/looks/current";
import { Reader, ReaderShell } from "@/app/t/[slug]/read/Reader";
import { stepAtQuery, waitJourney } from "./wait-fixture";
import "@/lib/font-faces.css";

// The whole page depends on the title, and every title is prerendered, so navigation may wait for it.
export const instant = false;

export function generateStaticParams() {
  return allTitles().map((t) => ({ slug: t.slug }));
}

export async function generateMetadata({ params }: PageProps<"/samples/[slug]/read">): Promise<Metadata> {
  const t = getTitle((await params).slug);
  return { title: t ? t.title : "Not found" };
}

export default async function ReadPage({ params, searchParams }: PageProps<"/samples/[slug]/read">) {
  const t = getTitle((await params).slug);
  if (!t) notFound();
  const query = await searchParams;
  const state = typeof query.state === "string" ? query.state : undefined;
  const at = typeof query.at === "string" ? query.at : null;
  const journey = state === "journey" ? stepAtQuery(waitJourney(), at) : undefined;
  return (
    <Suspense fallback={null}>
      <Edition title={t} story={getStory(t.slug)} journey={journey} />
    </Suspense>
  );
}

/** The world's look is read per request, so a look the builder sets shows on the next page load. */
async function Edition({
  title,
  story,
  journey,
}: {
  title: Title;
  story: SampleStory | null;
  journey?: ReturnType<typeof stepAtQuery>;
}) {
  await connection();
  const look = await currentKit(title.world);
  for (const href of lookFontFiles(look)) preload(href, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });

  return (
    <Suspense fallback={<ReaderShell look={look} />}>
      <Reader
        slug={title.slug}
        title={sampleReadTitle(title)}
        story={story}
        look={look}
        samples
        sampleData={{
          places: PLACES[title.world],
          paths: SAMPLE_PATHS,
          journey: journey
            ? { view: journey.input, atMs: journey.atMs, waitSinceMs: journey.waitSinceMs }
            : undefined,
        }}
      />
    </Suspense>
  );
}
