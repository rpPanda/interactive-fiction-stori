"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type CSSProperties, type ReactNode } from "react";
import type { Undo } from "@/src/builder/extract/answer";
import type { Part, Question, Scale } from "@/src/viewer/question-words";
import { answer, keepAsRead, takeBack } from "../../actions";
import q from "./questions.module.css";

const parts = (items: Part[]): ReactNode[] => items.map((p, i) => (typeof p === "string" ? p : <b key={i}>{p.b}</b>));

/** How a question was settled, kept on this page so its line and its Undo stay where the question was. */
interface Settled {
  how: "kept" | "changed" | "left" | "later";
  picks: Record<string, string>;
  /** What takes it back; null for a bulk keep (taken back from its own line) and for skipping for now. */
  undo: Undo | null;
}

type Give = { kind: "keep" } | { kind: "leave" } | { kind: "change"; picks: Record<string, string> };

function DoneLine({ question, settled }: { question: Question; settled: Settled }) {
  const lead = question.scale ? question.about : question.title;
  switch (settled.how) {
    case "later":
      return <>Skipped for now: {lead}</>;
    case "left":
      return question.scale ? (
        <>
          {lead}: you said the passage doesn’t show it, so it’s left out.
        </>
      ) : (
        <>
          <b>{lead}</b> You said no{question.asked ? "; nothing changes." : "; it’s left out."}
        </>
      );
    case "changed":
      return (
        <>
          {lead}:{" "}
          {(question.scale ?? []).map((s, i) => {
            const now = settled.picks[s.axis];
            return (
              <span key={s.axis}>
                {i ? ", " : ""}
                {now ? (
                  <>
                    you changed <s>{s.ours}</s> to <b>{now}</b>
                  </>
                ) : (
                  <>
                    you kept <b>{s.ours}</b>
                  </>
                )}
              </span>
            );
          })}
          .
        </>
      );
    default:
      return question.scale ? (
        <>
          {lead}: you kept {question.scale.map((s) => s.ours).join(" and ")} as read.
        </>
      ) : (
        <>
          <b>{lead}</b> You said yes{question.asked ? "; the change is made." : "; it’s kept as read."}
        </>
      );
  }
}

function Done({ question, settled, busy, onUndo }: { question: Question; settled: Settled; busy: boolean; onUndo: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // The question this replaces had the focus; the line that says what happened takes it.
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} tabIndex={-1} role="status" className={q.done}>
      <span className={q.where}>{question.where || question.about}</span>
      <p>
        <DoneLine question={question} settled={settled} />
      </p>
      <button type="button" className={q.text} onClick={onUndo} disabled={busy}>
        {settled.how === "later" ? "Show it again" : "Undo"}
      </button>
    </div>
  );
}

function ScaleRow({ scale, many, disabled, onPick, none }: { scale: Scale; many: boolean; disabled: boolean; onPick: (word: string) => void; none: ReactNode }) {
  return (
    <div role="group" aria-label={`${scale.label}: ${scale.words.join(", ")}`} className={q.scale} style={{ "--words": scale.words.length } as CSSProperties}>
      {many ? <span className={q.scaleLegend}>{scale.label}</span> : null}
      {scale.words.map((word) => (
        <button key={word} type="button" className={`${q.tile} ${word === scale.ours ? q.ours : ""}`} disabled={disabled} onClick={() => onPick(word)}>
          {word}
          {word === scale.ours ? <small>our reading</small> : null}
        </button>
      ))}
      {none}
    </div>
  );
}

function Card({ question, editing, busy, error, give, later }: { question: Question; editing: boolean; busy: boolean; error: string | undefined; give: (how: Settled["how"], body: Give) => void; later: () => void }) {
  const scales = question.scale ?? [];
  const none = (
    <button type="button" className={`${q.tile} ${q.none}`} disabled={busy} onClick={() => give("left", { kind: "leave" })}>
      The passage doesn’t show it
    </button>
  );
  return (
    <article className={q.q} aria-labelledby={`q-${question.id}`} aria-busy={busy}>
      <span className={q.where}>
        {question.where}
        <small>{question.about}</small>
      </span>
      <div className={q.body}>
        <h3 id={`q-${question.id}`}>{question.title}</h3>
        {question.instruction ? (
          <p className={q.said}>
            You said: <i>“{question.instruction}”</i>
          </p>
        ) : null}
        {question.quote.length ? (
          <div className={q.passage}>
            <blockquote className={q.quote}>
              {question.quote.map((e, i) => (e.mark ? <mark key={i}>{e.text}</mark> : e.text))}
            </blockquote>
            {question.passage ? (
              <Link href={question.passage.href} className={q.link}>
                {question.passage.label}
              </Link>
            ) : null}
          </div>
        ) : null}
        {question.diff ? (
          <div className={q.diff}>
            {question.diff.was ? (
              <del>
                <span className={q.sr}>Before: </span>
                {question.diff.was}
              </del>
            ) : null}
            {question.diff.now ? (
              <ins>
                <span className={q.sr}>After: </span>
                {question.diff.now}
              </ins>
            ) : null}
          </div>
        ) : null}
        {question.read.length ? <p className={q.read}>{parts(question.read)}</p> : null}
        {editing ? (
          <>
            {scales.length ? (
              <div className={q.scales}>
                {scales.map((s, i) => (
                  <ScaleRow
                    key={s.axis}
                    scale={s}
                    many={scales.length > 1}
                    disabled={busy}
                    none={scales.length === 1 && i === 0 ? none : null}
                    onPick={(word) => (word === s.ours ? give("kept", { kind: "keep" }) : give("changed", { kind: "change", picks: { [s.axis]: word } }))}
                  />
                ))}
              </div>
            ) : null}
            <div className={q.after}>
              {scales.length ? (
                scales.length > 1 ? (
                  none
                ) : null
              ) : (
                <div role="group" aria-label={question.title} className={q.yn}>
                  <button type="button" className={q.tile} disabled={busy} onClick={() => give("kept", { kind: "keep" })}>
                    {question.yes}
                  </button>
                  <button type="button" className={q.tile} disabled={busy} onClick={() => give("left", { kind: "leave" })}>
                    {question.no}
                  </button>
                </div>
              )}
              <button type="button" className={q.text} disabled={busy} onClick={later}>
                Skip for now
              </button>
            </div>
            <p className={q.hint}>{question.changes}</p>
          </>
        ) : null}
        {error ? (
          <p className={q.problem} role="alert">
            <strong>Not saved.</strong> {error}
          </p>
        ) : null}
      </div>
    </article>
  );
}

/**
 * The questions of one group: each answered with one tap, replaced by a line that says what was done and offers Undo.
 * Answers refresh the page, so a question that has gone from the server's list stays here while it holds its line.
 */
export function QuestionList({ worldId, questions, bulkIds, bulkAbout, editing }: { worldId: string; questions: Question[]; bulkIds: string[]; bulkAbout: string; editing: boolean }) {
  const [seen, setSeen] = useState(questions);
  const [prev, setPrev] = useState(questions);
  const [settled, setSettled] = useState<Record<string, Settled>>({});
  const [bulk, setBulk] = useState<{ ids: string[]; kept: number; left: number; undo: Undo } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [, start] = useTransition();

  if (questions !== prev) {
    setPrev(questions);
    const fresh = new Map(questions.map((x) => [x.id, x]));
    const known = new Set(seen.map((x) => x.id));
    setSeen([...seen.map((x) => fresh.get(x.id) ?? x), ...questions.filter((x) => !known.has(x.id))]);
  }
  const open = new Set(questions.map((x) => x.id));
  const visible = seen.filter((x) => open.has(x.id) || settled[x.id]);
  const keepable = bulkIds.filter((id) => !settled[id]);

  const fail = (id: string, error: string) => setErrors((e) => ({ ...e, [id]: error }));
  const clear = (ids: string[]) => {
    setSettled((s) => Object.fromEntries(Object.entries(s).filter(([id]) => !ids.includes(id))));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([id]) => !ids.includes(id))));
  };

  const give = (id: string, how: Settled["how"], body: Give) => {
    setBusy(id);
    start(async () => {
      const result = await answer({ worldId, proposalId: id, answer: body });
      setBusy(null);
      if (!result.ok) return fail(id, result.error);
      clear([id]);
      setSettled((s) => ({ ...s, [id]: { how, picks: body.kind === "change" ? body.picks : {}, undo: result.undo } }));
    });
  };

  const undo = (id: string) => {
    const s = settled[id];
    if (!s.undo) return clear([id]);
    setBusy(id);
    start(async () => {
      const result = await takeBack({ worldId, undo: s.undo });
      setBusy(null);
      if (result.ok) clear([id]);
      else fail(id, result.error);
    });
  };

  const keepAll = () => {
    setBusy("bulk");
    start(async () => {
      const result = await keepAsRead({ worldId, ids: keepable });
      setBusy(null);
      if (!result.ok) return fail("bulk", result.error);
      clear(["bulk"]);
      // Only what the server kept is settled here; the rest stays open to answer.
      const kept = result.kept ?? [];
      setSettled((s) => ({ ...s, ...Object.fromEntries(kept.map((id) => [id, { how: "kept" as const, picks: {}, undo: null }])) }));
      setBulk({ ids: kept, kept: kept.length, left: result.left ?? 0, undo: result.undo });
    });
  };

  const undoBulk = () => {
    if (!bulk) return;
    setBusy("bulk");
    start(async () => {
      const result = await takeBack({ worldId, undo: bulk.undo });
      setBusy(null);
      if (!result.ok) return fail("bulk", result.error);
      clear(bulk.ids);
      setBulk(null);
    });
  };

  return (
    <>
      {editing && bulk ? (
        <div className={q.done} role="status">
          <span className={q.where}>Kept</span>
          <p>
            Kept <b>{bulk.kept}</b> as read.{bulk.left ? ` ${bulk.left} could not be kept and are still below.` : ""}
          </p>
          <button type="button" className={q.text} onClick={undoBulk} disabled={busy === "bulk"}>
            Undo
          </button>
        </div>
      ) : null}
      {editing && keepable.length > 1 ? (
        <div className={q.bulk}>
          <p>
            In <b>{keepable.length}</b> of these questions about {bulkAbout} we read the right direction and a second reading only doubted the strength of the word. If our words look right to you, keep all {keepable.length} as read.
          </p>
          <button type="button" className={q.button} onClick={keepAll} disabled={busy === "bulk"}>
            {busy === "bulk" ? "Keeping…" : `Keep all ${keepable.length} as read`}
          </button>
        </div>
      ) : null}
      {errors.bulk ? (
        <p className={q.problem} role="alert">
          <strong>Not saved.</strong> {errors.bulk}
        </p>
      ) : null}
      {visible.map((x) =>
        settled[x.id] ? (
          <div key={x.id}>
            <Done question={x} settled={settled[x.id]} busy={busy === x.id} onUndo={() => undo(x.id)} />
            {errors[x.id] ? (
              <p className={q.problem} role="alert">
                <strong>Not undone.</strong> {errors[x.id]}
              </p>
            ) : null}
          </div>
        ) : (
          <Card
            key={x.id}
            question={x}
            editing={editing}
            busy={busy === x.id}
            error={errors[x.id]}
            give={(how, body) => give(x.id, how, body)}
            later={() => setSettled((s) => ({ ...s, [x.id]: { how: "later", picks: {}, undo: null } }))}
          />
        ),
      )}
    </>
  );
}
