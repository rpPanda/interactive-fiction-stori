import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { getFront, openQuestions, rightsSentence } from "@/src/viewer/author";
import { looksFor } from "@/src/viewer/look";
import { getWorldMap, INK_STEPS, KINDS, unitWord } from "@/src/viewer/map";
import { checkedEntities, mainPeople } from "@/src/viewer/people";
import { getProfile, listEntities, UUID, viewerDb } from "@/src/viewer/queries";
import { editingEnabled } from "@/src/world/edits";
import { VOICE_LABEL } from "@/src/world/describe";
import { NAME_MAX, RATING_LABEL } from "@/src/world/operations";
import { readiness } from "@/src/world/ready";
import { ChartSkeleton, PresenceChart } from "../chart";
import { Editable } from "../edit-form";
import { Masthead } from "../room";
import { SayItForm } from "../ready-forms";
import a from "../author.module.css";
import s from "../viewer.module.css";

export const metadata: Metadata = { title: "Your world" };

type Props = { params: Promise<{ worldId: string }> };

export default function OverviewPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={a.page}>
            <ChartSkeleton />
          </main>
        </>
      }
    >
      <Overview {...props} />
    </Suspense>
  );
}

const MOST_NAMED = 12;
const PLACES_SHOWN = 6;

/** How the voice's four aspects read to someone who wrote the book. */
const VOICE_WORDS: Record<Exclude<keyof typeof VOICE_LABEL, "anchor">, string> = { pointOfView: "Who tells it", tense: "When it is told", rhythm: "Rhythm", diction: "Words" };

/** What the kinds are called to someone who wrote the book. */
const KIND_WORDS: Record<string, string> = { character: "people", place: "places", faction: "groups", item: "things" };

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" });
const number = new Intl.NumberFormat("en-GB");

async function Overview({ params }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  const [map, front, entities, { voice }, open, looks, ready, checked, main] = await Promise.all([
    getWorldMap(db, worldId, "character"),
    getFront(db, worldId),
    listEntities(db, worldId),
    getProfile(db, worldId),
    openQuestions(db, worldId),
    looksFor(db, worldId),
    readiness(db, worldId),
    checkedEntities(db, worldId),
    mainPeople(db, worldId),
  ]);
  const checkedMain = main.filter((m) => m.checked).length;
  if (!map) notFound();
  const editing = editingEnabled();
  const unit = unitWord(map.columns.map((c) => c.label));
  const who = [...map.rows].sort((x, y) => y.mentions - x.mentions).slice(0, MOST_NAMED).map((r) => ({ ...r, status: [] }));
  const places = entities.filter((e) => e.kind === "place").sort((x, y) => y.mention_count - x.mention_count);
  const counts = KINDS.map((k) => ({ label: KIND_WORDS[k.kind], n: map.kindCounts.get(k.kind) ?? 0 })).filter((c) => c.n);
  const words = front.reduce((n, w) => n + w.words, 0);
  const brought = front[0]?.broughtIn;
  const voiceLines = Object.keys(VOICE_WORDS).flatMap((aspect) => {
    const line = voice[aspect];
    return line?.text ? [{ aspect, text: line.text }] : [];
  });
  const base = `/worlds/${worldId}`;

  return (
    <>
      <Masthead world={world} current="overview" note={ready.readyAt ? "Ready for a story" : "Not ready for a story yet"} />
      <main id="main" className={a.page}>
        <div className={a.top}>
          <div className={a.intro}>
            {editing ? (
              <Editable fields={{ worldId }} intent="rename" label="Rename world" view={<h1 className={a.title}>{world.name}</h1>}>
                <label className={s.field}>
                  <span>World name</span>
                  <input className={s.input} name="name" type="text" defaultValue={world.name} maxLength={NAME_MAX} autoComplete="off" required />
                </label>
              </Editable>
            ) : (
              <h1 className={a.title}>{world.name}</h1>
            )}
            <p className={a.meta}>
              {[
                front.map((w) => w.author).filter(Boolean).join(", "),
                `${map.columns.length} ${unit}${map.columns.length === 1 ? "" : "s"}${words ? `, ${number.format(words)} words` : ""}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <p className={a.lede}>
              This is what we found in your book. Look through it the way a reader would meet it: if someone is missing, misnamed or described wrongly, put
              it right here. No story is told in it until you mark it ready.
            </p>
            {brought ? <p className={a.meta}>Your book was brought in on {dateFormat.format(brought)}. It isn’t shown to readers or other authors.</p> : null}
          </div>

          <section className={a.ready} aria-labelledby="ready">
            <h2 id="ready" className={s.heading}>
              {ready.readyAt ? "Ready for a story" : "Before a story can be told in it"}
            </h2>
            <ol>
              <li>
                <Link href={`${base}/questions`}>
                  <i className={a.state} />
                  <b>Answer the questions that shape stories</b>
                  <span className={a.n}>{open || "None"}</span>
                  <small>Where a second reading wasn’t sure. Optional: until you answer, stories leave those readings out.</small>
                </Link>
              </li>
              {main.length ? (
                <li>
                  <Link href={`${base}/people`}>
                    <i className={a.state} data-done={checkedMain === main.length ? "" : undefined} />
                    <b>Check your main people</b>
                    <span className={a.n}>
                      {checkedMain} of {main.length}
                    </span>
                    <small>Read each one’s page and say “This is them”. Optional: the rest are used as we read them.</small>
                  </Link>
                </li>
              ) : null}
              <li>
                <Link href={`${base}/ready#the-page`}>
                  <i className={a.state} data-done={looks.current ? "" : undefined} />
                  <b>Choose the page stories are read on</b>
                  <span />
                  <small>{looks.current ? `${looks.current.look.name}.` : "Looks drafted from how your book sounds."}</small>
                </Link>
              </li>
              <li>
                <Link href={`${base}/ready#rating`}>
                  <i className={a.state} data-done={ready.rating ? "" : undefined} />
                  <b>Choose a rating</b>
                  <span />
                  {ready.rating ? <small>{RATING_LABEL[ready.rating]}.</small> : null}
                </Link>
              </li>
              <li>
                <Link href={`${base}/ready`}>
                  <i className={a.state} data-done={front.length ? "" : undefined} />
                  <b>Rights confirmed</b>
                  <span />
                  {front[0] ? <small>{rightsSentence(front[0].rightsBasis)}</small> : null}
                </Link>
              </li>
            </ol>
            <div className={a.readyGo}>
              <Link href={`${base}/ready`} className={a.button}>
                Go to Ready for a story
              </Link>
            </div>
          </section>
        </div>

        <section className={a.chartFrame} aria-labelledby="who">
          <div className={a.sectionHead}>
            <h2 id="who" className={s.heading}>
              Who’s in it, and where
            </h2>
            <p className={a.meta}>
              {counts.map((c) => `${c.n} ${c.label}`).join(", ")}.{who.length ? ` The ${who.length} named most, in order.` : ""}
              {who.some((r) => checked.has(r.id)) ? " A tick marks a page you’ve checked." : ""}
            </p>
          </div>
          {who.length ? (
            <>
              <PresenceChart
                worldId={worldId}
                kindLabel="The people named most"
                columns={map.columns}
                rows={who}
                namedOnce={[]}
                showOnce={false}
                cellHref={(e, c) => `${base}/map?cell=${e}.${c}#passages`}
                onceHref=""
                rowHref={(id) => `${base}/people/${id}`}
                checked={checked}
              />
              <div className={a.chartFoot}>
                <div className={s.legend}>
                  <span>Times named in a {unit}:</span>
                  {INK_STEPS.map((step) => (
                    <span key={step.step}>
                      <i className={s.swatch} data-step={step.step} aria-hidden="true" />
                      {step.label}
                    </span>
                  ))}
                </div>
                <Link href={`${base}/map`} className={a.link}>
                  All {map.kindCounts.get("character") ?? 0} people
                </Link>
              </div>
            </>
          ) : (
            <p className={a.lede}>No people were found in this world yet.</p>
          )}
        </section>

        <div className={a.two}>
          <section className={a.section} aria-labelledby="places">
            <div className={a.sectionHead}>
              <h2 id="places" className={s.heading}>
                Places
              </h2>
              {places.length > PLACES_SHOWN ? (
                <Link href={`${base}/places`} className={a.link}>
                  All {places.length}
                </Link>
              ) : null}
            </div>
            {places.length ? (
              <ul className={a.places}>
                {places.slice(0, PLACES_SHOWN).map((p) => (
                  <li key={p.id}>
                    <b>
                      <Link href={`${base}/places/${p.id}`}>{p.name}</Link>
                    </b>
                    <em>{p.mention_count}</em>
                    {p.description ? <span>{p.description}</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={a.meta}>No places were found in this world yet.</p>
            )}
          </section>
          <section className={a.section} aria-labelledby="sounds">
            <div className={a.sectionHead}>
              <h2 id="sounds" className={s.heading}>
                How it sounds
              </h2>
              <Link href={`${base}/profile`} className={a.link}>
                {editing ? "Change" : "See where it comes from"}
              </Link>
            </div>
            <p className={a.meta}>Every story set here is written to sound like this.</p>
            {voiceLines.length ? (
              <dl className={a.voice}>
                {voiceLines.map((l) => (
                  <div key={l.aspect}>
                    <dt>{VOICE_WORDS[l.aspect as keyof typeof VOICE_WORDS]}</dt>
                    <dd>{l.text}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className={a.meta}>Its voice has not been written down yet.</p>
            )}
          </section>
        </div>

        {editing ? (
          <section className={a.section} aria-labelledby="own">
            <h2 id="own" className={s.heading}>
              Something we got wrong?
            </h2>
            <SayItForm worldId={worldId} />
            <p className={a.hint}>We turn it into changes and bring them to you under Questions. Nothing changes until you say yes.</p>
          </section>
        ) : null}
      </main>
    </>
  );
}
