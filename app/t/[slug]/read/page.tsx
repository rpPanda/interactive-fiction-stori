import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { allTitles, getTitle } from "@/lib/catalogue";
import { kitFor } from "@/lib/kits";
import { getChapter } from "@/lib/reading";
import { Reader, type SampleState } from "./Reader";

// The whole page depends on the title, and every title is prerendered, so navigation may wait for it.
export const instant = false;

const STATES: SampleState[] = ["resume", "waiting", "offline", "won", "lost"];

export function generateStaticParams() {
  return allTitles().map((t) => ({ slug: t.slug }));
}

export async function generateMetadata({ params }: PageProps<"/t/[slug]/read">): Promise<Metadata> {
  const t = getTitle((await params).slug);
  return { title: t ? t.title : "Not found" };
}

export default async function ReadPage({ params, searchParams }: PageProps<"/t/[slug]/read">) {
  const t = getTitle((await params).slug);
  if (!t) notFound();
  const chapter = getChapter(t.slug);
  const fallback = <Reader title={t} chapter={chapter} kit={kitFor(t.world)} />;

  return (
    <Suspense fallback={fallback}>
      {searchParams.then(({ state }) => {
        const sample = STATES.find((s) => s === state);
        return (
          <Reader
            key={sample ?? "reading"}
            title={t}
            chapter={chapter}
            kit={kitFor(t.world)}
            sample={sample}
          />
        );
      })}
    </Suspense>
  );
}
