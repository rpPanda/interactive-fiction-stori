import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { bandStyle } from "@/components/Cover";
import { Masthead } from "@/components/Masthead";
import { YourBooksLink } from "@/components/YourBooksLink";
import { currentViewer } from "@/src/auth/access";
import { plateFor } from "@/src/plates";
import { worldAccess } from "@/src/publishing/visibility";
import { cardOf } from "@/src/story/card";
import { NO_PICKER } from "@/src/story/cast-policy";
import { castPickerOf } from "@/src/story/casting";
import { storyDb } from "@/src/story/service";
import { titleBySlug } from "@/src/story/titles";
import { EditionForm } from "./EditionForm";
import styles from "./edition.module.css";

// Everything on the page depends on a title read from the database at the moment of the request.
export const instant = false;

export const metadata: Metadata = { title: "Your edition" };

export default async function Edition({ params }: PageProps<"/t/[slug]/edition">) {
  await connection();
  const db = storyDb();
  const t = await titleBySlug(db, (await params).slug);
  if (!t || !worldAccess(await currentViewer(), t.world.gate)) notFound();

  // What the reader may choose of the cast and the way in; a world that cannot offer it offers none.
  const picker = await castPickerOf(db, t.world.id).catch(() => NO_PICKER);

  return (
    <>
      <Masthead band={bandStyle({ genre: "mystery" })} aside={<YourBooksLink />}>
        <strong className={styles.runningTitle}>{t.title}</strong>
        <span>Your edition</span>
      </Masthead>
      <EditionForm title={cardOf(t, await plateFor(db, t))} picker={picker} />
    </>
  );
}
