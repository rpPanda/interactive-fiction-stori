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

  return (
    <>
      <Masthead band={bandStyle({ genre: "mystery" })} aside={<YourBooksLink />}>
        <strong className={styles.runningTitle}>{t.title}</strong>
        <span>Your edition</span>
      </Masthead>
      <EditionForm title={cardOf(t, await plateFor(db, t))} />
    </>
  );
}
