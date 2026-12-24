import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { bandStyle } from "@/components/Cover";
import { Masthead } from "@/components/Masthead";
import fm from "@/components/FrontMatter.module.css";
import { allTitles, getTitle } from "@/lib/catalogue";
import { EditionForm } from "./EditionForm";

// The whole page depends on the title, and every title is prerendered, so navigation may wait for it.
export const instant = false;

export function generateStaticParams() {
  return allTitles().map((t) => ({ slug: t.slug }));
}

export async function generateMetadata({ params }: PageProps<"/samples/[slug]/edition">): Promise<Metadata> {
  const t = getTitle((await params).slug);
  return { title: t ? `Your edition, ${t.title}` : "Not found" };
}

export default async function EditionPage({ params }: PageProps<"/samples/[slug]/edition">) {
  const t = getTitle((await params).slug);
  if (!t) notFound();
  return (
    <>
      <Masthead band={bandStyle(t)}>
        <span className={fm.runningTitle}>{t.title}</span>
        <span>Your edition</span>
      </Masthead>
      <EditionForm title={t} />
    </>
  );
}
