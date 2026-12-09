import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { describeWork, DEFAULT_CAP_USD, estimateForWork, isRightsAnswer, jobForWork } from "@/src/builder/job";
import { UUID, viewerDb } from "@/src/viewer/queries";
import { editingEnabled } from "@/src/world/edits";
import { StartForm } from "../../book-forms";
import { OpenOnWide } from "../../wide-details";
import { Masthead } from "../../room";
import { aboutUsd, STEPS, usd } from "../../steps";
import a from "../../author.module.css";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "Check we’ve read it right" };

type Props = { params: Promise<{ workId: string }>; searchParams: Promise<{ rights?: string }> };

export default function CheckPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main className={a.page} />
        </>
      }
    >
      <Check {...props} />
    </Suspense>
  );
}

const number = new Intl.NumberFormat("en-GB");
const step = (words: number) => (words >= 3000 ? 4 : words >= 2000 ? 3 : words >= 1000 ? 2 : 1);

/** A person's reading of the stage times: "2 min", "under 1 min". */
const minutes = (seconds: number) => (seconds < 45 ? "under 1 min" : `${Math.round(seconds / 60)} min`);

const plural = (n: number, one: string, many = `${one}s`) => `${number.format(n)} ${n === 1 ? one : many}`;

async function Check({ params, searchParams }: Props) {
  await connection();
  const { workId } = await params;
  if (!UUID.test(workId)) notFound();
  const db = viewerDb();
  const work = await describeWork(db, workId);
  if (!work) notFound();
  // A book already being read, or read, goes to its own page.
  const job = await jobForWork(db, workId);
  if (job && ["queued", "running", "paused", "done"].includes(job.status)) redirect(`/worlds/reading/${job.id}`);

  const { rights: asked } = await searchParams;
  // The two stored values can't tell "I wrote it" from "I have written permission": either answer is the uploader's word.
  const rights = isRightsAnswer(asked) && (asked === "public_domain_us") === (work.work.rightsBasis === "public_domain_us") ? asked : work.work.rightsBasis === "public_domain_us" ? "public_domain_us" : "wrote_it";
  const estimate = await estimateForWork(db, workId);
  const editing = editingEnabled();

  const chapters = work.chapters.filter((c) => c.words > 0);
  const report = work.report;
  const shortest = chapters.reduce((m, c) => (c.words < m.words ? c : m), chapters[0]);
  const longest = chapters.reduce((m, c) => (c.words > m.words ? c : m), chapters[0]);
  const front = report.frontMatter;
  const back = report.backMatter;
  const found: string[] = [];
  if (report.shortDivisions.length) found.push(`${plural(report.shortDivisions.length, "very short chapter")}`);
  if (report.flaggedBlocks.length === 1) found.push("1 paragraph that looks like it was meant for software, not readers");
  else if (report.flaggedBlocks.length) found.push(`${number.format(report.flaggedBlocks.length)} paragraphs that look like they were meant for software, not readers`);
  if (report.replacementCharacters) found.push(`${plural(report.replacementCharacters, "character")} we couldn’t read`);
  const together = STEPS.find((x) => x.key === "reading")!.stages;
  const rows = STEPS.map((x) => {
    const own = estimate.stages.filter((e) => x.stages.includes(e.stage));
    return { ...x, usd: own.reduce((n, e) => n + e.usd, 0), seconds: own.reduce((n, e) => n + e.seconds, 0) };
  });

  return (
    <>
      <Masthead />
      <main className={`${a.page} ${a.check}`}>
        <div className={a.intro}>
          <h1 className={a.title}>Check we’ve read it right</h1>
          <p className={a.lede}>
            This is {work.work.title} divided into chapters, with what we set aside. Nothing has been read for meaning yet and nothing has been spent. If the chapters look right, start.
          </p>
        </div>

        <section className={a.section} aria-labelledby="h-book">
          <h2 id="h-book" className={s.heading}>
            Your book as we’ll read it
          </h2>
          <p className={a.totals}>
            <span>
              {number.format(chapters.length)}
              <small>{chapters.length === 1 ? "chapter" : "chapters"}</small>
            </span>
            <span>
              {number.format(report.paragraphs)}
              <small>paragraphs</small>
            </span>
            <span>
              {number.format(work.words)}
              <small>words</small>
            </span>
          </p>
          {chapters.length ? (
            <figure className={a.lengths}>
              <div
                className={a.strip}
                style={{ ["--cols" as string]: chapters.length }}
                role="img"
                aria-label={`Chapter lengths across ${chapters.length} chapters: the shortest is ${shortest.label} with ${number.format(shortest.words)} words, the longest ${longest.label} with ${number.format(longest.words)}.`}
              >
                {chapters.map((c) => (
                  <i key={c.address} data-s={step(c.words)} title={`${c.label} · ${number.format(c.words)} words`} />
                ))}
              </div>
              <figcaption className={s.legend}>
                <span>Length of each chapter:</span>
                {["under 1,000 words", "1,000–1,999", "2,000–2,999", "3,000 or more"].map((label, i) => (
                  <span key={label}>
                    <i className={s.swatch} data-step={i + 1} aria-hidden="true" />
                    {label}
                  </span>
                ))}
              </figcaption>
            </figure>
          ) : null}
          <OpenOnWide className={s.details} summary="Every chapter, with the heading we found in your file">
            <ol className={a.chapters}>
              {chapters.map((c, i) => (
                <li key={c.address}>
                  <span className={a.num}>{i + 1}</span>
                  <span className={a.h}>{c.title ? `${c.label} ${c.title}` : c.label}</span>
                  <span>{number.format(c.words)}</span>
                </li>
              ))}
            </ol>
          </OpenOnWide>
        </section>

        <section className={a.section} aria-labelledby="h-aside">
          <h2 id="h-aside" className={s.heading}>
            What we set aside, and why
          </h2>
          {front.blocks || back.blocks || report.captions ? (
            <>
              <p className={a.meta}>None of this is part of the story, so stories won’t draw on it.</p>
              <div>
                {front.blocks ? (
                  <div className={a.aside}>
                    <p className={a.what}>
                      Before the first chapter<small>{plural(front.words, "word")}</small>
                    </p>
                    <div className={a.body}>
                      <div className={a.firstlines} aria-label="Its first lines">
                        {front.preview.slice(0, 5).map((line, i) => (
                          <span key={i}>{line}</span>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}
                {back.blocks ? (
                  <div className={a.aside}>
                    <p className={a.what}>
                      After the last chapter<small>{plural(back.words, "word")}</small>
                    </p>
                    <div className={a.body}>
                      <div className={a.firstlines} aria-label="What comes after">
                        {back.preview.slice(0, 5).map((line, i) => (
                          <span key={i}>{line}</span>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}
                {report.captions ? (
                  <div className={a.aside}>
                    <p className={a.what}>
                      Picture captions<small>{report.captions} of them</small>
                    </p>
                    <div className={a.body}>
                      <p>The lines under pictures. They repeat the story rather than tell it.</p>
                    </div>
                  </div>
                ) : null}
              </div>
            </>
          ) : (
            <p className={a.meta}>Nothing: every line of your file is part of a chapter.</p>
          )}
          <p className={a.quiet}>
            <svg className={a.glyph} viewBox="0 0 14 14" aria-hidden="true">
              <path d="M1.5 7.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="2" />
            </svg>
            {found.length
              ? `We also looked for empty or very short chapters, text that looks like it was meant for software, and characters we couldn’t read. We found ${found.length > 1 ? `${found.slice(0, -1).join(", ")} and ${found.at(-1)}` : found[0]}.`
              : "We also looked for empty or very short chapters, text that looks like it was meant for software, not readers, and characters we couldn’t read. We found none."}
          </p>
        </section>

        <section className={a.section} aria-labelledby="h-cost">
          <h2 id="h-cost" className={a.costTitle}>
            Reading it takes about {estimate.minutes} {estimate.minutes === 1 ? "minute" : "minutes"} and {aboutUsd(estimate.usd)}
          </h2>
          <details className={s.details} open>
            <summary>What the time and money go on</summary>
            <table className={a.stages}>
              <thead>
                <tr>
                  <th scope="col">What we do</th>
                  <th scope="col" className={`${a.r} ${a.hide}`}>
                    About
                  </th>
                  <th scope="col" className={a.r}>
                    Cost
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key}>
                    <td>{r.doing}</td>
                    <td className={`${a.r} ${a.hide}`}>{r.stages.length === together.length ? `${minutes(r.seconds)}, together` : minutes(r.seconds)}</td>
                    <td className={a.r}>{usd(r.usd)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>In all, for a book this long</td>
                  <td className={`${a.r} ${a.hide}`}>about {estimate.minutes} min</td>
                  <td className={a.r}>{aboutUsd(estimate.usd)}</td>
                </tr>
              </tfoot>
            </table>
            <p className={a.meta}>
              From one real reading of a 120,000-word novel. A longer book takes longer and costs more, roughly in step with its length; it could come to as much as {usd(estimate.usdUpTo)}.
            </p>
          </details>
          {editing ? (
            <StartForm workId={workId} rights={rights} cap={DEFAULT_CAP_USD} />
          ) : (
            <p className={a.meta}>Editing is switched off on this server, so reading can’t be started here.</p>
          )}
        </section>

        <div className={a.wrongBox}>
          <details className={a.wrong}>
            <summary className={a.textAction}>Something’s wrong with the chapters</summary>
            <p>
              We find chapters by their headings. If two chapters have run together or one has split in two, give each chapter its own heading line in your file, such as “Chapter 12”, save it, and bring it in again. Nothing has been spent.{" "}
              <Link href="/worlds/new" className={a.link}>
                Bring in a new file
              </Link>
            </p>
          </details>
        </div>
      </main>
    </>
  );
}
