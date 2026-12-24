import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { passageLabel, unitWord } from "@/src/viewer/map";
import { getChecks, getSample } from "@/src/viewer/quality";
import { passageHref, topLabels, UUID, viewerDb } from "@/src/viewer/queries";
import { currentState, editingEnabled } from "@/src/world/edits";
import { ActionForm } from "../../../edit-form";
import { Masthead } from "../../../room";
import s from "../../../viewer.module.css";

export const metadata: Metadata = { title: "Check the sample" };

type Props = { params: Promise<{ worldId: string }> };

export default function SamplePage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={`${s.page} ${s.measure}`} />
        </>
      }
    >
      <Sample {...props} />
    </Suspense>
  );
}

const KIND_WORD: Record<string, string> = { fact: "Fact", moment: "Moment", event: "Event", knowledge: "What someone knows" };

async function Sample({ params }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  // The sample, its fingerprints and the verdicts come from one snapshot, so a verdict is given to what the page shows.
  const { sample, checks, labels } = await db
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute(async (trx) => {
      const state = await currentState(trx, worldId);
      return { sample: await getSample(trx, worldId, state), checks: await getChecks(trx, worldId), labels: await topLabels(trx, worldId) };
    });
  const unit = unitWord(labels);
  const editing = editingEnabled();
  const done = sample.filter((i) => checks.get(`${i.kind}:${i.id}`)?.token === i.token).length;

  return (
    <>
      <Masthead world={world} current="quality" />
      <main id="main" className={`${s.page} ${s.measure}`}>
        <div>
          <h1 className={s.title}>Check the sample</h1>
          <p className={s.lede}>
            {sample.length} items drawn from what the world holds, the same draw every time. Read each against its passage and say whether it
            holds. {done} of {sample.length} checked. <Link href={`/worlds/${worldId}/quality`} className={s.link}>Back to Quality</Link>
          </p>
        </div>
        <ol className={s.ledger}>
          {sample.map((item) => {
            const check = checks.get(`${item.kind}:${item.id}`);
            const current = check && check.token === item.token ? check : null;
            return (
              <li key={`${item.kind}:${item.id}`} className={s.proposal}>
                <div className={s.proposalBody}>
                  <p className={s.meta}>{KIND_WORD[item.kind]}</p>
                  <p>
                    <strong>{item.claim}</strong>
                  </p>
                  <ol className={s.samples}>
                    <li>
                      <blockquote>{item.passageText || `\u201c${item.quote}\u201d`}</blockquote>
                      {item.passage ? (
                        <Link href={passageHref(item.passage)} className={s.link}>
                          {passageLabel(item.passage, unit, false)}
                        </Link>
                      ) : null}
                    </li>
                  </ol>
                  {check && !current ? <p className={s.meta}>Checked before it changed; check it again.</p> : null}
                  {current?.note ? <p className={s.meta}>Note: {current.note}</p> : null}
                </div>
                <div className={s.decision}>
                  {current ? <strong>{current.holds ? "Holds" : "Does not hold"}</strong> : null}
                  {editing ? (
                    <ActionForm fields={{ worldId, kind: item.kind, itemId: item.id, token: item.token }} className={s.actions}>
                      <label className={s.field}>
                        <span>Note, optional</span>
                        <input name="note" maxLength={200} className={s.input} autoComplete="off" defaultValue={current?.note ?? ""} />
                      </label>
                      <button type="submit" name="holds" value="yes" className={s.button}>
                        Holds
                      </button>
                      <button type="submit" name="holds" value="no" className={s.textButton}>
                        Does not hold
                      </button>
                      <input type="hidden" name="intent" value="sample.check" />
                    </ActionForm>
                  ) : current ? null : (
                    <span className={s.meta}>Not checked</span>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </main>
    </>
  );
}
