import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FrontMatter } from "@/components/FrontMatter";
import { allTitles, getTitle } from "@/lib/catalogue";
import { CastForm } from "./CastForm";

// The whole page depends on the title, and every title is prerendered, so navigation may wait for it.
export const instant = false;

export function generateStaticParams() {
  return allTitles().map((t) => ({ slug: t.slug }));
}

export async function generateMetadata({ params }: PageProps<"/samples/[slug]/cast">): Promise<Metadata> {
  const t = getTitle((await params).slug);
  return { title: t ? `Cast, ${t.title}` : "Not found" };
}

export default async function CastPage({ params }: PageProps<"/samples/[slug]/cast">) {
  const t = getTitle((await params).slug);
  if (!t) notFound();
  return (
    <FrontMatter title={t} section="Cast">
      <CastForm slug={t.slug} cast={t.cast} seat={t.seat} suggestion={t.suggestion} />
    </FrontMatter>
  );
}
