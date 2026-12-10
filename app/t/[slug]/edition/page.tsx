import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { bandStyle } from "@/components/Cover";
import { Masthead } from "@/components/Masthead";
import { YourBooksLink } from "@/components/YourBooksLink";
import { currentViewer } from "@/src/auth/access";
import { plateFor } from "@/src/plates";
import { worldAccess } from "@/src/publishing/visibility";
import { listPacks } from "@/src/packs";
import { cardOf } from "@/src/story/card";
import { NO_PICKER } from "@/src/story/cast-policy";
import { castPickerOf } from "@/src/story/casting";
import { StoryPlan, tellerOptions } from "@/src/story/plan";
import { storyDb } from "@/src/story/service";
import { titleBySlug } from "@/src/story/titles";
import { EditionForm } from "./EditionForm";
import { narrationChoices, type NarrationChoices } from "./terms";
import styles from "./edition.module.css";

// Everything on the page depends on a title read from the database at the moment of the request.
export const instant = false;

export const metadata: Metadata = { title: "Your edition" };

/** How the title may be told: who may tell it, as its plan allows, and the authors to write it in. */
async function choicesFor(planId: string): Promise<NarrationChoices> {
  const row = await storyDb().selectFrom("story_plan_pool").select("plan").where("id", "=", planId).executeTakeFirst();
  const plan = StoryPlan.safeParse(row?.plan);
  return narrationChoices(plan.success ? tellerOptions(plan.data) : [{ kind: "protagonist", name: null }], listPacks("author"), plan.success ? plan.data.narrationAsked : undefined);
}

export default async function Edition({ params }: PageProps<"/t/[slug]/edition">) {
  await connection();
  const db = storyDb();
  const t = await titleBySlug(db, (await params).slug);
  if (!t || !worldAccess(await currentViewer(), t.world.gate)) notFound();

  // What the reader may choose of the cast and the way in; a world that cannot offer it offers none.
  const picker = await castPickerOf(db, t.world.id).catch(() => NO_PICKER);

  return (
    <>
      <Masthead band={bandStyle({ genre: t.genre })} aside={<YourBooksLink />}>
        <strong className={styles.runningTitle}>{t.title}</strong>
        <span>Your edition</span>
      </Masthead>
      <EditionForm title={cardOf(t, await plateFor(db, t))} narration={await choicesFor(t.planId)} picker={picker} />
    </>
  );
}
