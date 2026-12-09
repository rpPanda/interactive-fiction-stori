"use client";

import Link from "next/link";
import { useActionState, useRef, useState, useTransition, type ReactNode } from "react";
import { answerBuild, bringIn, startReading, suggest } from "./book-actions";
import a from "./author.module.css";

const RIGHTS: { value: string; title: string; note: string }[] = [
  { value: "wrote_it", title: "I wrote it, and I hold the rights", note: "You haven’t signed the right to adapt it over to a publisher or anyone else." },
  { value: "permission", title: "I have written permission from the person who holds the rights", note: "For example from the author, their estate, or the publisher who holds them." },
  { value: "public_domain_us", title: "It is in the public domain in the United States", note: "Usually because it was first published in 1930 or earlier." },
];

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

function FileGlyph({ crossed = false }: { crossed?: boolean }) {
  return (
    <svg viewBox="0 0 36 44" aria-hidden="true">
      <path d="M2 2h22l10 10v30H2z" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <path d="M24 2v10h10" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <path d={crossed ? "M9 21l18 16M27 21L9 37" : "M8 20h20M8 26h20M8 32h14"} stroke="currentColor" strokeWidth="2.5" />
    </svg>
  );
}

function Problem({ children }: { children: ReactNode }) {
  return (
    <div className={a.err} role="alert">
      {children}
    </div>
  );
}

export function BringInForm() {
  const [state, action, working] = useActionState(bringIn, null);
  const [starting, startTransition] = useTransition();
  const pending = working || starting;
  const [file, setFile] = useState<{ name: string; bytes: number } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [guessing, startGuess] = useTransition();
  const touched = useRef({ title: false, author: false });

  const chosen = (chosenFile: File | undefined) => {
    setFileError(null);
    if (!chosenFile) return setFile(null);
    setFile({ name: chosenFile.name, bytes: chosenFile.size });
    touched.current = { title: false, author: false };
    startGuess(async () => {
      const form = new FormData();
      form.set("file", chosenFile);
      const guess = await suggest(null, form);
      if (!guess) return;
      if (!guess.ok) return setFileError(guess.error);
      if (!touched.current.title) setTitle(guess.title);
      if (!touched.current.author) setAuthor(guess.author ?? "");
    });
  };

  return (
    // Submitted by hand so a refusal leaves the chosen file and answers where they are: a form action would reset them.
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
      aria-busy={pending}
      className={a.formStack}
    >
      <section className={a.part} aria-labelledby="h-file">
        <h2 id="h-file" className={a.partHeading}>
          Your file
        </h2>
        <label className={file ? a.blank : `${a.blank} ${a.blankEmpty}`}>
          <input type="file" name="file" accept=".txt,.md,.markdown,text/plain,text/markdown" className={a.fileInput} onChange={(e) => chosen(e.target.files?.[0])} required />
          {file ? (
            <>
              <FileGlyph />
              <span className={a.file}>
                <b>{file.name}</b>
                <span>{guessing ? "Looking at it…" : `${size(file.bytes)}`}</span>
              </span>
              <span className={a.textAction}>Choose another</span>
            </>
          ) : (
            <>
              <span className={a.dropLine}>
                Drop your book on this box
                <span>or choose it from your computer</span>
              </span>
              <span className={a.button}>Choose a file</span>
            </>
          )}
        </label>
        {fileError ? (
          <Problem>
            <p>
              <b>{fileError}</b>
            </p>
            <p>Nothing has been spent.</p>
          </Problem>
        ) : null}
        <p className={a.formats}>
          <b>Plain text (.txt) or Markdown (.md).</b> Give each chapter its own heading, such as “Chapter 12”. Word, EPUB and PDF aren’t read yet.
        </p>
      </section>

      <section className={a.part} aria-labelledby="h-name">
        <h2 id="h-name" className={a.partHeading}>
          What it’s called
        </h2>
        <div className={a.twoFields}>
          <label className={a.field}>
            <span>Title</span>
            <input
              name="title"
              value={title}
              required
              maxLength={300}
              autoComplete="off"
              className={a.input}
              onChange={(e) => {
                touched.current.title = true;
                setTitle(e.target.value);
              }}
            />
          </label>
          <label className={a.field}>
            <span>Author</span>
            <input
              name="author"
              value={author}
              maxLength={200}
              autoComplete="off"
              className={a.input}
              onChange={(e) => {
                touched.current.author = true;
                setAuthor(e.target.value);
              }}
            />
          </label>
        </div>
        <p className={a.hint}>We take these from the file. Change them if they’re wrong; readers will see them.</p>
      </section>

      <fieldset className={a.part}>
        <legend className={a.partHeading}>Whose book it is</legend>
        <div className={a.options}>
          {RIGHTS.map((r) => (
            <label key={r.value} className={a.option}>
              <input type="radio" name="rights" value={r.value} required />
              <b>{r.title}</b>
              <small>{r.note}</small>
            </label>
          ))}
        </div>
        <p className={a.must}>Choose one to go on. Choosing is your word that it’s true.</p>
      </fieldset>

      <div className={a.private}>
        <svg viewBox="0 0 18 22" aria-hidden="true">
          <path d="M4 10V6.5a5 5 0 0 1 10 0V10" fill="none" stroke="currentColor" strokeWidth="2.2" />
          <path d="M1 10h16v11H1z" fill="currentColor" />
        </svg>
        <div>
          <p>
            <b>It stays yours.</b> It isn’t shown to readers or other authors; stories are written new, in your world.
          </p>
          <p className={a.hint}>To read it, we send its text to the AI models we use. What they may keep, and our own terms, are not decided yet.</p>
        </div>
      </div>

      <div className={a.send}>
        <button type="submit" className={a.button} disabled={pending}>
          {pending ? "Dividing it into chapters…" : "Read the chapters"}
        </button>
        <p className={a.hint}>This only divides the book into chapters. It takes a few seconds and costs nothing.</p>
        {state ? (
          <Problem>
            <p>
              <b>{state.error}</b>
            </p>
            {state.goOn ? (
              <p>
                <Link href={state.goOn} className={a.link}>
                  Go on with that one
                </Link>
              </p>
            ) : null}
          </Problem>
        ) : null}
      </div>
    </form>
  );
}

export function StartForm({ workId, rights, cap }: { workId: string; rights: string; cap: number }) {
  const [state, action, pending] = useActionState(startReading, null);
  return (
    <form action={action} aria-busy={pending} className={a.startForm}>
      <input type="hidden" name="workId" value={workId} />
      <input type="hidden" name="rights" value={rights} />
      <label className={a.field}>
        <span>Stop and ask me if it goes past</span>
        <span className={a.money}>
          <span aria-hidden="true">$</span>
          <input name="cap" type="number" inputMode="decimal" min="0.5" max="1000" step="0.01" defaultValue={cap.toFixed(2)} required className={a.input} />
        </span>
      </label>
      <div className={a.go2}>
        <button type="submit" className={a.button} disabled={pending}>
          {pending ? "Starting…" : "Start reading my book"}
        </button>
        {state ? (
          <p className={a.problem} role="alert">
            {state.error}
          </p>
        ) : null}
      </div>
    </form>
  );
}

/** The answers a paused, stopped or failed reading waits for. */
export function AnswerForm({ jobId, carryOn, tryAgain, stop }: { jobId: string; carryOn: { fromCapUsd: number; toCapUsd: number; status: "paused" | "stopped"; label: string } | null; tryAgain: boolean; stop: string | null }) {
  const [state, action, pending] = useActionState(answerBuild, null);
  return (
    <form action={action} aria-busy={pending} className={a.answer}>
      <input type="hidden" name="jobId" value={jobId} />
      {carryOn ? (
        <>
          <input type="hidden" name="fromCap" value={carryOn.fromCapUsd} />
          <input type="hidden" name="toCap" value={carryOn.toCapUsd} />
          <input type="hidden" name="status" value={carryOn.status} />
        </>
      ) : null}
      <div className={a.actions}>
        {carryOn ? (
          <button type="submit" name="intent" value="carry-on" className={a.button} disabled={pending}>
            {carryOn.label}
          </button>
        ) : null}
        {tryAgain ? (
          <button type="submit" name="intent" value="try-again" className={a.button} disabled={pending}>
            Try again
          </button>
        ) : null}
        {stop ? (
          <button type="submit" name="intent" value="stop" className={a.textButton} disabled={pending}>
            {stop}
          </button>
        ) : null}
      </div>
      {state ? (
        <p className={a.problem} role="alert">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
