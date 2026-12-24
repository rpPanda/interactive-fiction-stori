import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireSuperadmin, requireWorld } from "@/src/auth/access";
import { getChecks, getQuality, getSample, precisionOf, SAMPLE_KINDS } from "@/src/viewer/quality";
import { UUID, viewerDb } from "@/src/viewer/queries";
import { currentState } from "@/src/world/edits";
import { Masthead } from "../../room";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "Quality" };

type Props = { params: Promise<{ worldId: string }> };

export default function QualityPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={`${s.page} ${s.measure}`} />
        </>
      }
    >
      <Quality {...props} />
    </Suspense>
  );
}

const pct = (x: number | null) => (x === null ? "—" : `${(x * 100).toFixed(1)}%`);
const KIND_WORD: Record<string, string> = { fact: "Facts", moment: "Moments", event: "Events", knowledge: "What people know" };

async function Quality({ params }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  await requireSuperadmin();
  const world = await requireWorld(worldId, "view");
  const [q, state, checks] = await Promise.all([getQuality(db, worldId), currentState(db, worldId), getChecks(db, worldId)]);
  const precision = precisionOf(await getSample(db, worldId, state), checks);
  const cost = q.cost.reduce((n, c) => n + c.usd, 0);

  return (
    <>
      <Masthead world={world} current="quality" />
      <main id="main" className={`${s.page} ${s.measure}`}>
        <div>
          <h1 className={s.title}>Quality</h1>
          <p className={s.lede}>
            Numbers, not an impression: how much of what the builder proposed survived its checks, how much of a reader&rsquo;s answer key it
            found, and how much of a person&rsquo;s sample holds.
          </p>
        </div>

        <section className={s.section} aria-labelledby="precision">
          <div className={s.panelHead}>
            <h2 id="precision" className={s.heading}>
              Sampled precision
            </h2>
            <Link href={`/worlds/${worldId}/quality/sample`} className={s.link}>
              Check the sample
            </Link>
          </div>
          <p className={s.meta}>A fixed sample of what the world holds, each checked by a person against its passage. The share that holds is the world&rsquo;s estimated accuracy.</p>
          <div className={s.tableScroll} role="region" aria-labelledby="precision" tabIndex={0}>
            <table className={s.standings}>
              <thead>
                <tr>
                  <th scope="col">Kind</th>
                  <th scope="col">Checked</th>
                  <th scope="col">Holds</th>
                  <th scope="col">Precision</th>
                </tr>
              </thead>
              <tbody>
                {SAMPLE_KINDS.map((k) => (
                  <tr key={k}>
                    <th scope="row">{KIND_WORD[k]}</th>
                    <td className={s.num}>
                      {precision[k].checked} of {precision[k].sampled}
                    </td>
                    <td className={s.num}>{precision[k].holds}</td>
                    <td className={s.num}>{pct(precision[k].precision)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className={s.section} aria-labelledby="recall">
          <h2 id="recall" className={s.heading}>
            Answer-key recall
          </h2>
          {q.recall ? (
            <>
              <p className={s.meta}>
                Of what a reader of the book would know, the share the world holds. Scored{" "}
                {q.recall.at.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}; run{" "}
                <code>npm run quality -- --world {worldId}</code> to score again.
              </p>
              {q.recall.report.books.map((b) => (
                <div key={b.work} className={s.section}>
                  <div className={s.tableScroll} role="region" aria-label={`Recall for ${b.work}`} tabIndex={0}>
                    <table className={s.standings}>
                      <thead>
                        <tr>
                          <th scope="col">{b.work}</th>
                          <th scope="col">Keyed</th>
                          <th scope="col">Found</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <th scope="row">People and places</th>
                          <td className={s.num}>{b.entities.keyed}</td>
                          <td className={s.num}>{pct(b.entities.recall)}</td>
                        </tr>
                        {b.relationships ? (
                          <tr>
                            <th scope="row">Relationships</th>
                            <td className={s.num}>{b.relationships.keyed}</td>
                            <td className={s.num}>{pct(b.relationships.recall)}</td>
                          </tr>
                        ) : null}
                        {b.facts ? (
                          <tr>
                            <th scope="row">Facts</th>
                            <td className={s.num}>{b.facts.keyed}</td>
                            <td className={s.num}>{pct(b.facts.recall)}</td>
                          </tr>
                        ) : null}
                      </tbody>
                    </table>
                  </div>
                  {[...b.entities.missing, ...(b.relationships?.missing ?? []), ...(b.facts?.missing ?? [])].length ? (
                    <details className={s.details}>
                      <summary>
                        Missed <span>{b.entities.missing.length + (b.relationships?.missing.length ?? 0) + (b.facts?.missing.length ?? 0)}</span>
                      </summary>
                      <ul className={s.list}>
                        {[...b.entities.missing, ...(b.relationships?.missing ?? []), ...(b.facts?.missing ?? [])].map((m) => (
                          <li key={m}>{m}</li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>
              ))}
            </>
          ) : (
            <p className={s.meta}>
              Not scored yet. Run <code>npm run quality -- --world {worldId}</code>; it reads the answer keys, which the builder itself never sees.
            </p>
          )}
        </section>

        <section className={s.section} aria-labelledby="passrate">
          <h2 id="passrate" className={s.heading}>
            Evidence pass rate
          </h2>
          <p className={s.meta}>
            Applied: passed every check. Waiting: a check doubted it and a person decides under Review. Refused: no quote in the passage, or the
            types do not fit. Facts, events and knowledge share one judge
            {q.stages[1].runs ? ` (supports ${q.judgeFacts.supports}, partly ${q.judgeFacts.partly}, no ${q.judgeFacts.no})` : ""}.
          </p>
          <div className={s.tableScroll} role="region" aria-labelledby="passrate" tabIndex={0}>
            <table className={s.standings}>
              <thead>
                <tr>
                  <th scope="col">Stage</th>
                  <th scope="col">Proposed</th>
                  <th scope="col">Applied</th>
                  <th scope="col">Waiting</th>
                  <th scope="col">Refused</th>
                  <th scope="col">Pass rate</th>
                </tr>
              </thead>
              <tbody>
                {q.stages.map((st) => (
                  <tr key={st.stage}>
                    <th scope="row">{st.stage}</th>
                    <td className={s.num}>{st.proposed}</td>
                    <td className={s.num}>{st.accepted}</td>
                    <td className={s.num}>{st.flagged}</td>
                    <td className={s.num}>{st.rejected}</td>
                    <td className={s.num}>{st.proposed ? pct(st.accepted / st.proposed) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {q.flags.length ? (
            <p className={s.meta}>
              Open flags now:{" "}
              {q.flags.map((f, i) => (
                <span key={f.kind}>
                  {i ? ", " : ""}
                  {f.n} {KIND_WORD[f.kind]?.toLowerCase() ?? f.kind}
                </span>
              ))}
              . <Link href={`/worlds/${worldId}/review`} className={s.link}>Review them</Link>
            </p>
          ) : null}
        </section>

        {q.coverage.length ? (
          <section className={s.section} aria-labelledby="coverage">
            <h2 id="coverage" className={s.heading}>
              Coverage
            </h2>
            <p className={s.meta}>
              Facts applied per 1,000 words, thinnest parts first ({q.coverage.length} of {q.partCount} parts extracted). A thin part may need a
              person.
            </p>
            <ul className={s.list}>
              {q.coverage.slice(0, 8).map((c) => (
                <li key={c.unit}>
                  {c.label}{" "}
                  <span className={s.meta}>
                    {c.perThousand} per 1,000 words ({c.facts} facts, {c.events} events, {c.words.toLocaleString("en-GB")} words)
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className={s.section} aria-labelledby="cost">
          <h2 id="cost" className={s.heading}>
            Cost and time
          </h2>
          <p className={s.meta}>
            ${cost.toFixed(3)} in {q.cost.reduce((n, c) => n + c.calls, 0)} model calls, about {Math.round(q.seconds / 60)} minutes of building. Calls reused
            from an earlier run cost nothing and are not counted.
          </p>
          <ul className={s.list}>
            {q.cost.map((c) => (
              <li key={c.stage}>
                {c.stage} <span className={s.meta}>${c.usd.toFixed(3)}, {c.calls} calls</span>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </>
  );
}
