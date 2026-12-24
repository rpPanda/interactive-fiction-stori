import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense, type CSSProperties } from "react";
import { requireWorld } from "@/src/auth/access";
import { INK_STEPS, unitWord } from "@/src/viewer/map";
import { UUID, viewerDb } from "@/src/viewer/queries";
import { getQuestions, pairStrip } from "@/src/viewer/questions";
import { groupQuestions, queueIsEmpty, type Question } from "@/src/viewer/question-words";
import { editingEnabled } from "@/src/world/edits";
import { RefreshWhileWorking } from "../../refresh-while";
import { Masthead } from "../../room";
import a from "../../author.module.css";
import { AskForm } from "./ask-form";
import { GroupSelect } from "./group-select";
import { QuestionList } from "./queue";
import q from "./questions.module.css";

export const metadata: Metadata = { title: "Questions" };

type Props = { params: Promise<{ worldId: string }>; searchParams: Promise<{ show?: string; group?: string; all?: string; groups?: string }> };

export default function QuestionsPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={a.page} />
        </>
      }
    >
      <Questions {...props} />
    </Suspense>
  );
}

const IN_GROUP = 8;
const WAITING = 12;
const GROUPS_LISTED = 8;

const number = new Intl.NumberFormat("en-GB");
const mentions = (x: Question) => Math.min(...x.people.slice(0, 2).map((p) => p.mentions), Number.MAX_SAFE_INTEGER);

async function Questions({ params, searchParams }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  const { questions, requests } = await getQuestions(db, worldId);
  const query = await searchParams;
  const editing = editingEnabled();
  const { shape, wait } = groupQuestions(questions);
  const shapeCount = shape.reduce((n, g) => n + g.questions.length, 0);
  const view = query.show === "wait" || (!shape.length && wait.length && !query.group && query.show !== "shape") ? "wait" : "shape";
  // The group in view is named in the address, so answering its last question leaves its answers on the page rather than moving to another group.
  if (view === "shape" && !query.group && shape.length) redirect(`/worlds/${worldId}/questions?group=${shape[0].key}`);
  const group = view === "shape" ? shape.find((g) => g.key === query.group) : undefined;
  const settledGroup = view === "shape" && !group;
  const all = query.all === "1";
  const base = `/worlds/${worldId}/questions`;

  const waiting = [...wait].sort((x, y) => mentions(y) - mentions(x) || (x.column ?? 0) - (y.column ?? 0) || x.id.localeCompare(y.id));
  const inView = view === "shape" ? (group?.questions ?? []) : waiting;
  const cap = view === "shape" ? IN_GROUP : WAITING;
  const shown = all ? inView : inView.slice(0, cap);
  const strip = group && group.people.length === 2 ? await pairStrip(db, worldId, group.people[0].id, group.people[1].id, group.questions) : null;
  // The book's own word for its parts, read from where its questions sit ("Chapter 6").
  const unit = unitWord(group?.questions.map((x) => x.where) ?? []);
  const working = requests.some((r) => r.state === "working");
  const hasFeelings = inView.some((x) => x.kind === "feeling");
  const listed = query.groups === "all" ? shape : shape.slice(0, GROUPS_LISTED).concat(group && !shape.slice(0, GROUPS_LISTED).includes(group) ? [group] : []);
  const options = shape.map((g) => ({ href: `${base}?group=${g.key}`, label: `${g.label} · ${g.questions.length}` }));

  return (
    <>
      <Masthead world={world} current="questions" />
      <main id="main" className={a.page}>
        <div className={q.head}>
          <h1 className={a.title}>Questions</h1>
          <p className={a.lede}>
            Places where we read your book one way and a second reading wasn’t sure, and changes you asked for. You know the book: one tap settles each. Until
            you answer, your world leaves that reading out, so no story will lean on it.
          </p>
        </div>

        <nav className={q.counts} aria-label="Which questions">
          <Link href={base} aria-current={view === "shape" ? "page" : undefined}>
            Shape stories <span>{shapeCount}</span>
          </Link>
          <Link href={`${base}?show=wait`} aria-current={view === "wait" ? "page" : undefined}>
            Can wait <span>{wait.length}</span>
          </Link>
        </nav>

        {!editing ? <p className={a.hint}>Answering is switched off on this server, so these are shown to read.</p> : null}
        {working ? <RefreshWhileWorking /> : null}

        {queueIsEmpty(questions.length, query) ? (
          <div className={q.empty}>
            <h2 className={a.heading}>Nothing is waiting for an answer</h2>
            <p className={a.lede}>Every reading we weren’t sure about has been settled, or there were none. Say anything we missed below, or go on to get the world ready.</p>
            <Link href={`/worlds/${worldId}/ready`} className={a.link}>
              Go to Ready for a story
            </Link>
          </div>
        ) : (
          <div className={`${q.desk} ${view === "wait" ? q.single : ""}`}>
            {view === "shape" ? (
              <aside className={q.groups} aria-label="Questions by who they are about">
                <h2>About the people readers meet most</h2>
                {listed.map((g) => (
                  <Link key={g.key} href={`${base}?group=${g.key}${query.groups === "all" ? "&groups=all" : ""}`} aria-current={g.key === group?.key ? "true" : undefined}>
                    {g.label} <span>{g.questions.length}</span>
                  </Link>
                ))}
                {shape.length > listed.length ? (
                  <Link href={`${base}?group=${group?.key ?? ""}&groups=all`} className={q.moreGroups}>
                    All {shape.length} groups
                  </Link>
                ) : null}
                {wait.length ? (
                  <p className={a.meta}>
                    The rest, {number.format(wait.length)}, are about people readers rarely meet. They can wait; your world opens without them.{" "}
                    <Link href={`${base}?show=wait`} className={a.link}>
                      See them
                    </Link>
                  </p>
                ) : null}
                <GroupSelect options={options} current={`${base}?group=${group?.key ?? ""}`} />
              </aside>
            ) : null}

            <section className={q.group} aria-labelledby="group">
              <div className={q.groupHead}>
                <h2 id="group">{group ? group.label : view === "wait" ? "Can wait" : "Answered here"}</h2>
                <p className={a.meta}>
                  {settledGroup
                    ? "Every question about them is answered. Their answers stay below until you leave this page, each with its Undo."
                    : view === "wait"
                    ? "These are about people readers rarely meet. They hold nothing up: your world opens without them, and a story never leans on a reading you haven’t answered."
                    : hasFeelings
                      ? `How each feels about the other, ${unit} by ${unit}. Readers who meet them will meet them as they stand at that point in the book.`
                      : "What we read about them, and where we weren’t sure."}
                </p>
                {strip && strip.cells.length ? (
                  <div className={q.pairstrip}>
                    <div
                      className={q.strip}
                      style={{ "--cols": strip.cells.length } as CSSProperties}
                      role="img"
                      aria-label={`Across ${strip.cells.length} ${unit}s of the book: the two share a moment in ${strip.shared}; ${strip.asked} hold a question.`}
                    >
                      {strip.cells.map((c, i) => (
                        <i key={i} data-s={c.step || undefined} data-q={c.question ? "" : undefined} />
                      ))}
                    </div>
                    <div className={q.nums} style={{ "--cols": strip.cells.length } as CSSProperties} aria-hidden="true">
                      {strip.cells.map((_, i) => (
                        <span key={i} data-tick={i === 0 || (i + 1) % 5 === 0 ? "" : undefined} data-major={i === 0 || (i + 1) % 10 === 0 ? "" : undefined}>
                          {i + 1}
                        </span>
                      ))}
                    </div>
                    <div className={q.legend}>
                      <span>
                        {INK_STEPS.map((step) => (
                          <i key={step.step} className={q.sw} data-s={step.step} />
                        ))}{" "}
                        Moments between them, by how many ({INK_STEPS.map((s) => s.label).join(", ")})
                      </span>
                      <span>
                        <i className={q.qkey} /> A question
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>

              <QuestionList
                key={`${view}:${query.group ?? ""}`}
                worldId={worldId}
                questions={shown}
                bulkIds={inView.filter((x) => x.strengthOnly).map((x) => x.id)}
                bulkAbout={group ? group.label : "people readers rarely meet"}
                editing={editing}
              />

              {settledGroup && shape.length ? (
                <Link href={`${base}?group=${shape[0].key}`} className={a.link}>
                  On to {shape[0].label}
                </Link>
              ) : null}

              {inView.length > shown.length ? (
                <p className={`${a.meta} ${q.later}`}>
                  {inView.length - shown.length} more{group ? ` about ${group.label}` : ""}.{" "}
                  <Link href={`${base}?${view === "wait" ? "show=wait&" : `group=${group?.key ?? ""}&`}all=1`} className={a.link}>
                    Show them
                  </Link>
                </p>
              ) : null}
            </section>
          </div>
        )}

        {editing ? (
          <section className={q.own} aria-labelledby="own">
            <h2 id="own" className={a.heading}>
              {group ? `Something about ${group.label} we haven’t asked?` : "Something we haven’t asked?"}
            </h2>
            {requests.length ? (
              <ul className={q.requests}>
                {requests.map((r) => (
                  <li key={r.id} className={a.hint} role={r.state === "failed" ? "alert" : "status"}>
                    <b>{r.state === "working" ? "Reading" : r.state === "failed" ? "Couldn’t read" : "Nothing to change"}</b> “{r.instruction}”
                    {r.state === "working" ? ": this takes up to a minute; the page updates by itself." : r.detail ? `: ${r.detail}` : "."}
                  </li>
                ))}
              </ul>
            ) : null}
            <AskForm worldId={worldId} scope={group ? `This is for the whole book, not only ${group.label}.` : "This is for the whole book."} />
          </section>
        ) : null}
      </main>
    </>
  );
}
