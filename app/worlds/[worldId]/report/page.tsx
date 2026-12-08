import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import type { IngestReport } from "@/src/corpus/parse";
import type { SurveyReport } from "@/src/builder/survey/run";
import { getReports, getWorld, viewerDb } from "@/src/viewer/queries";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "Build report" };

type Props = { params: Promise<{ worldId: string }> };

export default function ReportPage({ params }: Props) {
  return (
    <main className={s.page}>
      <Suspense fallback={<p className={s.meta}>Loading report…</p>}>
        <Report params={params} />
      </Suspense>
    </main>
  );
}

function Listing({ title, items }: { title: string; items: string[] }) {
  return (
    <details className={s.details}>
      <summary>
        {title} ({items.length})
      </summary>
      {items.length ? (
        <ul className={s.list}>
          {items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      ) : (
        <p className={s.meta}>None.</p>
      )}
    </details>
  );
}

async function Report({ params }: Props) {
  await connection();
  const { worldId } = await params;
  const db = viewerDb();
  const world = await getWorld(db, worldId).catch(() => undefined);
  if (!world) notFound();
  const { runs, works, curatorEdits } = await getReports(db, worldId);
  const survey = runs.find((r) => r.stage === "survey" && r.report)?.report as unknown as SurveyReport | undefined;

  return (
    <>
      <nav className={s.crumbs} aria-label="Breadcrumb">
        <Link href="/worlds">Worlds</Link>
        <span aria-hidden="true">/</span>
        <Link href={`/worlds/${worldId}`}>{world.name}</Link>
        <span aria-hidden="true">/</span>
        <span>Build report</span>
      </nav>
      <h1 className={s.title}>Build report</h1>

      {works.map((w) => {
        const r = w.report as unknown as IngestReport;
        return (
          <section key={w.slug} className={s.section} aria-label={`Ingest of ${w.title}`}>
            <h2>Ingest: {w.title}</h2>
            <dl className={s.facts}>
              <dt>Source</dt>
              <dd>{w.source_url ?? "uploaded file"}</dd>
              <dt>Divisions by level</dt>
              <dd>{Object.entries(r.divisionsByLevel).map(([level, n]) => `level ${level}: ${n}`).join(", ")}</dd>
              <dt>Paragraphs</dt>
              <dd>
                {r.paragraphs} ({r.paragraphWords.toLocaleString("en-GB")} words, {(r.keptShare * 100).toFixed(1)}% of the text)
              </dd>
              <dt>Front matter cut</dt>
              <dd>{r.frontMatter.words} words</dd>
              <dt>Back matter cut</dt>
              <dd>{r.backMatter.words} words</dd>
              <dt>Flagged blocks</dt>
              <dd>{r.flaggedBlocks.length}</dd>
            </dl>
            <Listing title="Front matter, first lines" items={r.frontMatter.preview} />
            <Listing title="Back matter, first lines" items={r.backMatter.preview} />
          </section>
        );
      })}

      {survey ? (
        <section className={s.section} aria-labelledby="survey">
          <h2 id="survey">Survey</h2>
          <dl className={s.facts}>
            <dt>Windows</dt>
            <dd>{survey.windows}</dd>
            <dt>Model calls</dt>
            <dd>
              {survey.calls.count}, {survey.calls.failed} failed
              {survey.reusedRun ? " (stored outputs reused, no new calls)" : ""}
            </dd>
            <dt>Tokens</dt>
            <dd>
              {survey.calls.inputTokens.toLocaleString("en-GB")} in, {survey.calls.outputTokens.toLocaleString("en-GB")} out (
              {survey.calls.reasoningTokens.toLocaleString("en-GB")} reasoning)
            </dd>
            <dt>Cost</dt>
            <dd>${survey.calls.costUsd.toFixed(4)}</dd>
            <dt>Entities</dt>
            <dd>
              {survey.entities}: {Object.entries(survey.entitiesByKind).map(([k, n]) => `${n} ${k}`).join(", ")}
            </dd>
            <dt>Aliases</dt>
            <dd>
              {survey.aliases.proposed} proposed, {survey.aliases.dropped} dropped
            </dd>
            <dt>State hash</dt>
            <dd>
              <code>{survey.stateHash.slice(0, 16)}</code>
            </dd>
          </dl>
          <p className={s.meta}>The lists below describe the survey before review. Reviewed changes are listed under curator edits.</p>
          <Listing title="Curator edits" items={curatorEdits} />
          <Listing title="Entities with no mention" items={survey.zeroMentionEntities} />
          <Listing title="Possible merges" items={survey.possibleMerges.map((m) => `"${m.form}": ${m.entities.join(" / ")}`)} />
          <Listing
            title="One name, two kinds"
            items={survey.kindConflicts.map((c) => `${c.name}: ${c.kinds.join(" / ")}${c.chosen ? `, settled as ${c.chosen}` : ", kept apart"}`)}
          />
          <Listing title="Shared aliases" items={survey.aliases.ambiguous.map((a) => `${a.alias} (${a.entity})`)} />
          <Listing
            title="Importance that disagrees with mentions"
            items={survey.importanceDisagreements.map((d) => `${d.name}: ${d.importance}, ${d.mentionsInWindow} mentions in window ${d.window + 1}`)}
          />
          <Listing title="Rejected candidates" items={survey.rejectedCandidates.map((r) => `${r.kind}: ${r.name} (${r.reason})`)} />
          <Listing
            title="Dropped aliases"
            items={survey.aliases.droppedList.map((d) => `${d.alias} for ${d.entity} (${d.reason})`)}
          />
        </section>
      ) : (
        <p>No survey has run for this world.</p>
      )}
    </>
  );
}
