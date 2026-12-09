import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FrontMatter } from "@/components/FrontMatter";
import { allTitles, getTitle } from "@/lib/catalogue";
import { TitlePage } from "./TitlePage";

// The whole page depends on the title, and every title is prerendered, so navigation may wait for it.
export const instant = false;

export function generateStaticParams() {
  return allTitles().map((t) => ({ slug: t.slug }));
}

export async function generateMetadata({ params }: PageProps<"/samples/[slug]/title-page">): Promise<Metadata> {
  const t = getTitle((await params).slug);
  return { title: t ? `Title page, ${t.title}` : "Not found" };
}

export default async function TitlePageRoute({ params }: PageProps<"/samples/[slug]/title-page">) {
  const t = getTitle((await params).slug);
  if (!t) notFound();
  return (
    <FrontMatter title={t} section="Title page" wide>
      <TitlePage title={t} />
    </FrontMatter>
  );
}
