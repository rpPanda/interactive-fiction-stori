import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { allTitles, getTitle } from "@/lib/catalogue";
import { Opening } from "./Opening";

// The whole page depends on the title, and every title is prerendered, so navigation may wait for it.
export const instant = false;

export function generateStaticParams() {
  return allTitles().map((t) => ({ slug: t.slug }));
}

export async function generateMetadata({ params }: PageProps<"/t/[slug]/opening">): Promise<Metadata> {
  const t = getTitle((await params).slug);
  return { title: t ? t.title : "Not found" };
}

export default async function OpeningPage({ params }: PageProps<"/t/[slug]/opening">) {
  const t = getTitle((await params).slug);
  if (!t) notFound();
  return <Opening title={t} />;
}
