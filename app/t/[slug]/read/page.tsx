import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { preload } from "react-dom";
import { Suspense } from "react";
import { allTitles, getTitle } from "@/lib/catalogue";
import { lookFontFiles } from "@/lib/look";
import { PUBLISHED } from "@/lib/published-looks";
import { getChapter } from "@/lib/reading";
import { Reader, ReaderShell } from "./Reader";
import "@/lib/font-faces.css";

// The whole page depends on the title, and every title is prerendered, so navigation may wait for it.
export const instant = false;

export function generateStaticParams() {
  return allTitles().map((t) => ({ slug: t.slug }));
}

export async function generateMetadata({ params }: PageProps<"/t/[slug]/read">): Promise<Metadata> {
  const t = getTitle((await params).slug);
  return { title: t ? t.title : "Not found" };
}

export default async function ReadPage({ params }: PageProps<"/t/[slug]/read">) {
  const t = getTitle((await params).slug);
  if (!t) notFound();
  const chapter = getChapter(t.slug);
  const look = PUBLISHED[t.world];
  for (const href of lookFontFiles(look)) preload(href, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });

  return (
    <Suspense fallback={<ReaderShell look={look} />}>
      <Reader title={t} chapter={chapter} look={look} />
    </Suspense>
  );
}
