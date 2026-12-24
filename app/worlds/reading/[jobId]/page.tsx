import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { jobProgress, type JobView, type StageView } from "@/src/builder/job";
import { startBuildRunner } from "@/src/work";
import { workTitle } from "@/src/viewer/author";
import { authorizeJob, NEEDS_KEY, requireJob } from "@/src/auth/access";
import { viewerDb } from "@/src/viewer/queries";
import { AnswerForm } from "../../book-forms";
import { RefreshWhileWorking } from "../../refresh-while";
import { Masthead } from "../../room";
import { aboutUsd, carryOnOffer, STEPS, usd, type Step } from "../../steps";
import a from "../../author.module.css";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "Reading your book" };

type Props = { params: Promise<{ jobId: string }> };

export default function ReadingPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead yourWorlds />
          <main id="main" className={a.page} />
        </>
      }
    >
      <Reading {...props} />
    </Suspense>
  );
}

/** Where a build stands, in the masthead. */
const STATUS_WORDS: Record<JobView["status"], string> = { queued: "Being read", running: "Being read", paused: "Waiting for you", failed: "Stopped on a problem", stopped: "Stopped here", done: "Read" };
const number = new Intl.NumberFormat("en-GB");
const POLL_MS = 2 * 60 * 60 * 1000;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Tick() {
  return (
    <svg className={a.glyph} viewBox="0 0 14 14" aria-hidden="true">
      <path d="M1.5 7.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

/** A step's state from the stages it is made of: any trouble, else any running, else all done, else to come. */
function stepState(step: Step, view: JobView): { kind: "done" | "now" | "later" | "trouble"; stage: StageView | null } {
  const own = view.stages.filter((x) => step.stages.includes(x.stage));
  const trouble = own.find((x) => x.view === "trouble");
  if (trouble) return { kind: "trouble", stage: trouble };
  const now = own.find((x) => x.view === "now");
  if (now) return { kind: "now", stage: now };
  if (own.every((x) => x.view === "done")) return { kind: "done", stage: null };
  // Part-way through a step made of several stages: the first one still to come is the one being read next.
  return own.some((x) => x.view === "done") ? { kind: "now", stage: own.find((x) => x.view !== "done") ?? null } : { kind: "later", stage: null };
}

async function Reading({ params }: Props) {
  await connection();
  // A build is its book's owner's: not found for anyone else, or where editing is off, before anything is loaded.
  const { jobId } = await params;
  await requireJob(jobId, "view");
  const db = viewerDb();
  // The poll that finds nothing working on a build sets it going again, but only for a reader who may spend on it: a GET
  // (a prefetch, a link someone else sent) never starts paid work. TODO(BYOK): check the key the job recorded (key_owner), not the reader's.
  const spend = await authorizeJob(jobId, "spend", db);
  if (spend.ok) await startBuildRunner(db, jobId);
  const view = await jobProgress(db, jobId);
  if (!view) notFound();
  const work = await workTitle(db, view.workId);
  const title = work?.title ?? "your book";
  const working = view.status === "queued" || view.status === "running";
  const finished = view.status === "done";
  const ended = finished || view.status === "stopped";
  const states = STEPS.map((step) => ({ step, ...stepState(step, view) }));
  const firstLater = states.findIndex((x) => x.kind === "later");
  const spent = usd(view.spentUsd);
  const total = aboutUsd(Number((view.spentUsd + view.moreUsd).toFixed(2)));
  const counts = view.found.counts;
  const offer = carryOnOffer(view.capUsd, view.moreUsd);
  const world = view.worldId ? `/worlds/${view.worldId}` : null;
  const moreHidden = Math.max(0, counts.character - view.found.people.length);

  return (
    <>
      <Masthead book={{ title, status: STATUS_WORDS[view.status] }} yourWorlds />
      <main id="main" className={`${a.page} ${a.reading}`}>
        {working ? <RefreshWhileWorking forMs={POLL_MS} /> : null}
        {!spend.ok && spend.reason === "needs_key" && !ended ? <p className={a.meta}>{NEEDS_KEY} Reading is on hold until you do.</p> : null}
        <div className={a.intro}>
          <h1 className={a.title}>{finished ? `${title} has been read` : view.status === "stopped" ? `Reading ${title}: stopped here` : `Reading ${title}`}</h1>
          <p className={a.lede}>
            {finished
              ? "Every step is done. Look through what we found, put right anything that’s wrong, then mark it ready for a story."
              : `We’re reading your book in ${STEPS.length} steps. You don’t need to watch; the people we’ve found so far are listed here as we go, so you can start recognising your book.`}
          </p>
        </div>

        <p className={a.nowLine}>
          {ended ? (
            <>
              <span>
                {view.minutesSoFar} {view.minutesSoFar === 1 ? "minute" : "minutes"}
                <small> in all</small>
              </span>
              <span className={a.cost}>{spent} spent</span>
            </>
          ) : (
            <>
              <span>
                {view.minutesSoFar} {view.minutesSoFar === 1 ? "minute" : "minutes"} in{working ? <small> about {view.moreMinutes} to go</small> : null}
              </span>
              <span className={a.cost}>
                {spent} spent <small>of {total}</small>
              </span>
            </>
          )}
        </p>
        <p className="visually-hidden" aria-live="polite">
          {states.find((x) => x.kind === "now")?.step.doing}
        </p>

        {view.message || view.status === "paused" || view.status === "failed" || view.status === "stopped" ? (
          <div className={a.trouble}>
            <p className={a.problemLine}>
              {view.status === "stopped" ? "You stopped here. Everything read so far is kept." : (view.message ?? "Reading is waiting for you.")}
            </p>
            {view.status === "paused" && offer ? (
              <p className={a.problemMore}>
                Carrying on raises the limit to {usd(offer.toCapUsd)}. The steps left are expected to cost about {usd(view.moreUsd)} more: that is spend, not room under the limit. Carrying on picks up where it stopped: steps that finished are kept, and work that was in the middle of a step may be asked of the model again. Stopping lets you check what we have, and you can carry on later.
              </p>
            ) : null}
            {view.status === "failed" ? <p className={a.problemMore}>You can try again, or stop here and check what we have.</p> : null}
            {view.status === "paused" || view.status === "failed" || view.status === "stopped" ? (
              <AnswerForm
                jobId={view.id}
                carryOn={offer && (view.status === "paused" || view.status === "stopped") ? { ...offer, status: view.status, label: `Carry on to ${usd(offer.toCapUsd)}` } : null}
                tryAgain={view.status === "failed"}
                stop={view.status === "stopped" ? null : "Stop here and check what we have"}
              />
            ) : null}
            {world && view.status === "stopped" ? (
              <p>
                <Link href={world} className={a.link}>
                  Check what we have
                </Link>
              </p>
            ) : null}
          </div>
        ) : null}

        {finished && world ? (
          <div className={a.actions}>
            <Link href={world} className={a.button}>
              See your world
            </Link>
          </div>
        ) : null}

        <div className={a.desk}>
          <ol className={`${a.steps} ${finished ? a.doneList : ""}`} aria-label="The steps of reading your book">
            {states.map(({ step, kind, stage }, i) => {
              const strip = stage?.progress ?? view.stages.find((x) => step.stages.includes(x.stage) && x.progress)?.progress ?? null;
              const read = strip ? strip.done : 0;
              const got =
                step.key === "survey" && kind === "done"
                  ? [counts.character && plural(counts.character, "person", "people"), counts.place && plural(counts.place, "place"), counts.faction && plural(counts.faction, "group"), counts.item && plural(counts.item, "thing")].filter(Boolean).join(", ")
                  : null;
              const unread = view.stages.filter((x) => step.stages.includes(x.stage)).flatMap((x) => x.unread);
              return (
                <li key={step.key} className={kind === "now" ? `${a.step} ${a.live}` : a.step} aria-current={kind === "now" ? "step" : undefined}>
                  <span className={kind === "later" ? `${a.stateWord} ${a.later}` : a.stateWord}>
                    {kind === "done" ? (
                      <>
                        <Tick />
                        Done
                      </>
                    ) : kind === "now" ? (
                      "Now"
                    ) : kind === "trouble" ? (
                      "Needs a look"
                    ) : i === firstLater ? (
                      "Next"
                    ) : i === states.length - 1 ? (
                      "Last"
                    ) : (
                      "Then"
                    )}
                  </span>
                  <div className={a.body}>
                    {finished ? <p className={a.doneTitle}>{step.doing}</p> : <h2>{step.doing}</h2>}
                    {finished ? null : <p>{step.says}</p>}
                    {got ? <p className={a.got}>{got}</p> : null}
                    {unread.length ? <p className={a.got}>We couldn’t read {unread.join(", ")}.</p> : null}
                    {strip && kind !== "done" && kind !== "later" ? (
                      <>
                        <p className={a.got}>
                          {kind === "trouble"
                            ? `${read} of ${strip.total} ${strip.unit} read`
                            : `${strip.unit === "chapters" ? "Chapter" : "Part"} ${Math.min(read + 1, strip.total)} of ${strip.total}`}
                        </p>
                        <div
                          className={a.liveStrip}
                          style={{ ["--cols" as string]: strip.total }}
                          role="img"
                          aria-label={`${read} of ${strip.total} ${strip.unit} read.`}
                        >
                          {Array.from({ length: strip.total }, (_, n) => (
                            <i key={n} data-s={n < read ? "4" : undefined} className={n === read && working ? a.at : undefined} />
                          ))}
                        </div>
                        <div className={s.legend}>
                          <span>
                            <i className={`${a.sw} ${a.swRead}`} /> Read
                          </span>
                          <span>
                            <i className={`${a.sw} ${a.swAt}`} /> Being read
                          </span>
                          <span>
                            <i className={`${a.sw} ${a.swNot}`} /> To come
                          </span>
                        </div>
                      </>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>

          <section className={a.found} aria-labelledby="h-found">
            <h2 id="h-found" className={s.heading}>
              {finished ? "What we found" : "Found so far"}
            </h2>
            {view.found.people.length ? (
              <>
                <p className={a.meta}>
                  {finished
                    ? "The people your book names most, as we’ve described them. Some descriptions will be off; open one to check it."
                    : "The people your book names most, as we’ve described them. Some descriptions will be off; you can check them when we’re done."}
                </p>
                {view.found.people.map((p) => (
                  <div key={p.id} className={a.person}>
                    <b>{world ? <Link href={`${world}/people/${p.id}`}>{p.name}</Link> : p.name}</b>
                    <span className={a.count}>{number.format(p.mentions)} times</span>
                    {p.description ? <p>{p.description}</p> : null}
                  </div>
                ))}
                <p className={a.meta}>
                  {moreHidden ? `And ${plural(moreHidden, "more person", "more people")}` : "And"}
                  {counts.place ? `${moreHidden ? ", " : " "}${plural(counts.place, "place")}` : ""}
                  {counts.faction ? `, ${plural(counts.faction, "group")}` : ""}
                  {counts.item ? `, ${plural(counts.item, "thing")}` : ""}.
                </p>
              </>
            ) : (
              <p className={a.meta}>Nobody yet: the first step finds the people, places, groups and things, and they’ll appear here as it goes.</p>
            )}
          </section>
        </div>

        {working ? (
          <div className={a.leave}>
            <p>You can close this page. Reading carries on, and this page shows where it has got to when you come back.</p>
            <p className={a.meta}>
              Find it again under <Link href="/worlds" className={a.link}>Worlds</Link>, in the books being read.
            </p>
          </div>
        ) : null}
      </main>
    </>
  );
}
