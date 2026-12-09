import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { bandStyle } from "@/components/Cover";
import { Masthead } from "@/components/Masthead";
import type { Tone } from "@/lib/catalogue";
import { storyDb } from "@/src/story/service";
import { titleBySlug } from "@/src/story/titles";
import { EditionForm } from "./EditionForm";
import styles from "./edition.module.css";
import { MOOD_DEFAULT } from "./terms";

// Everything on the page depends on a title read from the database at the moment of the request.
export const instant = false;

export const metadata: Metadata = { title: "Your edition" };

export default async function Edition({ params }: PageProps<"/t/[slug]/edition">) {
  await connection();
  const t = await titleBySlug(storyDb(), (await params).slug);
  if (!t) notFound();
  // The title's own mood arrives with the engine's terms; until then a story is told tense.
  const defaultTone = (t as { defaults?: { tone?: Tone } }).defaults?.tone ?? MOOD_DEFAULT;

  return (
    <>
      <Masthead band={bandStyle({ genre: "mystery" })}>
        <strong className={styles.runningTitle}>{t.title}</strong>
        <span>Your edition</span>
      </Masthead>
      <EditionForm
        title={{
          slug: t.slug,
          title: t.title,
          hook: t.hook,
          question: t.question,
          world: t.world.name,
          author: t.author,
          telling: t.tellingLine,
          defaultTone,
        }}
      />
    </>
  );
}
