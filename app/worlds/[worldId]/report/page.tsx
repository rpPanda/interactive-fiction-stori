import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import type { IngestReport } from "@/src/corpus/parse";
import type { SurveyReport } from "@/src/builder/survey/run";
import { KIND_PLURAL } from "@/src/viewer/map";
import { getReports, UUID, viewerDb } from "@/src/viewer/queries";
import { editingEnabled } from "@/src/world/edits";
import { AskBar } from "../../ask";
import { Masthead } from "../../room";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "Build report" };

type Props = { params: Promise<{ worldId: string }> };

const n = (value: number) => value.toLocaleString("en-GB");

export default function ReportPage({ params }: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={s.page}>
            <p className={s.meta}>Loading the report…</p>
          </main>
        </>
      }
    >
      <Report params={params} />
    </Suspense>
  );
}

/** "12 parts, with 3 sections inside them": the book's structure, outermost level first. */
function describeParts(byLevel: Record<string, number>): string {
  const counts = Object.entries(byLevel)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([, count]) => count);
  const names = ["parts", "sections inside them", "subsections inside those"];
  return counts.map((count, i) => (i === 0 ? `${count} ${names[0]}` : `with ${count} ${names[i] ?? "more inside"}`)).join(", ");
}

function Listing({ title, items }: { title: string; items: string[] }) {
  return (
    <details className={s.details}>
      <summary>
        {title} <span>{items.length}</span>
      </summary>
      {items.length ? (
        <ul className={s.list}>
          {items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      ) : (
        <p className={`${s.meta} ${s.list}`}>None.</p>
      )}
    </details>
  );
}

async function Report({ params }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  const { runs, works, curatorEdits } = await getReports(db, worldId);
  const survey = runs.find((r) => r.stage === "survey" && r.report)?.report as unknown as SurveyReport | undefined;

  return (
    <>
      <Masthead world={world} books={works.map((w) => w.title).join(", ")} current="report" />
      {editingEnabled() ? <AskBar worldId={worldId} /> : null}
      <main id="main" className={`${s.page} ${s.narrow}`}>
        <div>
          <h1 className={s.title}>Build report</h1>
          <p className={s.lede}>How this world was made from its books: what was cut, what the survey found, and what a reviewer changed.</p>
        </div>

        {works.map((w) => {
          const r = w.report as unknown as IngestReport;
          return (
            <section key={w.slug} className={s.section} aria-label={`Ingest of ${w.title}`}>
              <h2 className={s.heading}>Ingest: {w.title}</h2>
              <dl className={s.facts}>
                <dt>Source</dt>
                <dd>{w.source_url ?? "Uploaded file"}</dd>
                <dt>Parts</dt>
                <dd>{describeParts(r.divisionsByLevel)}</dd>
                <dt>Paragraphs</dt>
                <dd>
                  {n(r.paragraphs)}, {n(r.paragraphWords)} words ({(r.keptShare * 100).toFixed(1)}% of the file)
                </dd>
                <dt>Cut before the text</dt>
                <dd>{n(r.frontMatter.words)} words</dd>
                <dt>Cut after the text</dt>
                <dd>{n(r.backMatter.words)} words</dd>
                <dt>Flagged paragraphs</dt>
                <dd>{r.flaggedBlocks.length}</dd>
              </dl>
              <Listing title="Cut before the text, first lines" items={r.frontMatter.preview} />
              <Listing title="Cut after the text, first lines" items={r.backMatter.preview} />
            </section>
          );
        })}

        {survey ? (
          <section className={s.section} aria-labelledby="survey">
            <h2 id="survey" className={s.heading}>
              Survey
            </h2>
            <dl className={s.facts}>
              <dt>Read in</dt>
              <dd>{survey.windows} windows of the text, one model call each</dd>
              <dt>Model calls</dt>
              <dd>
                {survey.calls.count}, {survey.calls.failed} failed
                {survey.reusedRun ? ", reused from an earlier run" : ""}
              </dd>
              <dt>Tokens</dt>
              <dd>
                {n(survey.calls.inputTokens)} in, {n(survey.calls.outputTokens)} out ({n(survey.calls.reasoningTokens)} reasoning)
              </dd>
              <dt>Cost</dt>
              <dd>${survey.calls.costUsd.toFixed(4)}</dd>
              <dt>Entities found</dt>
              <dd>
                {survey.entities}: {Object.entries(survey.entitiesByKind).map(([k, c]) => `${c} ${KIND_PLURAL[k] ?? k}`).join(", ")}
              </dd>
              <dt>Aliases</dt>
              <dd>
                {survey.aliases.proposed} proposed, {survey.aliases.dropped} dropped
              </dd>
            </dl>
          </section>
        ) : (
          <p className={s.lede}>No survey has run for this world.</p>
        )}

        <section className={s.section} aria-labelledby="review">
          <h2 id="review" className={s.heading}>
            Review
          </h2>
          <p className={s.meta}>
            The survey&rsquo;s questions as it left them. Edits made since are listed first.
          </p>
          <Listing title="Reviewer edits" items={curatorEdits} />
          {survey ? (
            <>
              <Listing title="Possible duplicates" items={survey.possibleMerges.map((m) => `“${m.form}”: ${m.entities.join(" / ")}`)} />
              <Listing
                title="One name, two kinds"
                items={survey.kindConflicts.map((c) => `${c.name}: ${c.kinds.join(" / ")}${c.chosen ? `, settled as ${c.chosen}` : ", kept apart"}`)}
              />
              <Listing title="Shared names" items={survey.aliases.ambiguous.map((a) => `${a.alias} (${a.entity})`)} />
              <Listing title="No mention found" items={survey.zeroMentionEntities} />
              <Listing
                title="Importance that disagrees with mentions"
                items={survey.importanceDisagreements.map((d) => `${d.name}: ${d.importance}, ${d.mentionsInWindow} mentions in window ${d.window + 1}`)}
              />
              <Listing title="Rejected candidates" items={survey.rejectedCandidates.map((r) => `${r.kind}: ${r.name} (${r.reason})`)} />
              <Listing title="Dropped aliases" items={survey.aliases.droppedList.map((d) => `${d.alias} for ${d.entity} (${d.reason})`)} />
            </>
          ) : null}
        </section>
      </main>
    </>
  );
}
