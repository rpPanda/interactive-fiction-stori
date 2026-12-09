import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FrontMatter } from "@/components/FrontMatter";
import { allTitles, getTitle } from "@/lib/catalogue";
import { NoteForm } from "./NoteForm";

// The whole page depends on the title, and every title is prerendered, so navigation may wait for it.
export const instant = false;

export function generateStaticParams() {
  return allTitles().map((t) => ({ slug: t.slug }));
}

export async function generateMetadata({ params }: PageProps<"/samples/[slug]/note">): Promise<Metadata> {
  const t = getTitle((await params).slug);
  return { title: t ? `A note on this edition, ${t.title}` : "Not found" };
}

export default async function NotePage({ params }: PageProps<"/samples/[slug]/note">) {
  const t = getTitle((await params).slug);
  if (!t) notFound();
  return (
    <FrontMatter title={t} section="A note on this edition">
      <NoteForm slug={t.slug} title={t.title} length={t.length} defaults={t.defaults} />
    </FrontMatter>
  );
}
