"use client";

import { useState, useSyncExternalStore } from "react";
import { REPORT_LABEL, REPORT_NOTE_MAX, REPORT_REASONS } from "@/src/publishing/visibility";
import { reportEdition, restoreEdition, shareEdition, takeDownEdition, type EditionResult } from "./actions";
import styles from "./edition.module.css";

const noop = () => () => {};
/** This site's own address, which only the browser knows; empty while the server renders. */
const useOrigin = () => useSyncExternalStore(noop, () => window.location.origin, () => "");

function Problem({ state }: { state: EditionResult | null }) {
  return state?.ok === false ? (
    <p className={styles.problem} role="alert">
      <strong>Not saved.</strong> {state.error}
    </p>
  ) : null;
}

const CHOICES = [
  { value: "private", label: "Only you", note: "Nobody else can open it." },
  { value: "unlisted", label: "People you send a link to", note: "Anyone with the link can read it. It is listed nowhere." },
  { value: "public", label: "Everyone", note: "Listed under the stories set in its world." },
] as const;

/** The owner's choice of who can read the edition, and the link to send once it is open. */
export function ShareControl({ storyId, current, publicId, worldOpen }: { storyId: string; current: string; publicId: string | null; worldOpen: boolean }) {
  const origin = useOrigin();
  const [state, setState] = useState<EditionResult | null>(null);
  const [saved, setSaved] = useState(publicId);
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const link = saved ? `${origin}/e/${saved}` : "";
  if (!worldOpen) return <p className={styles.note}>Its world is private, so this stays yours.</p>;
  return (
    <form
      className={styles.share}
      aria-busy={pending}
      action={async (form) => {
        setPending(true);
        const done = await shareEdition(storyId, String(form.get("visibility")));
        setPending(false);
        setState(done);
        if (done.ok && done.publicId) setSaved(done.publicId);
      }}
    >
      <fieldset>
        <legend>Who can read this edition</legend>
        <div className={styles.choices}>
          {CHOICES.map((o) => (
            <label key={o.value} className={styles.choice}>
              <input type="radio" name="visibility" value={o.value} defaultChecked={current === o.value} required />
              <b>{o.label}</b>
              <small>{o.note}</small>
            </label>
          ))}
        </div>
      </fieldset>
      <div className={styles.row}>
        <button type="submit" className="button" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        {state?.ok ? <span className={styles.note}>Saved.</span> : null}
      </div>
      {link && current !== "private" ? (
        <div className={styles.row}>
          <label className={styles.linkField}>
            <span>Link to send</span>
            <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <button type="button" className="textlink" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false))}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      ) : null}
      <p className={styles.note}>It shows your chapters and the turns you took. It never shows your name.</p>
      <Problem state={state} />
    </form>
  );
}

/** A report: a reason from the list, a note, Send. */
export function ReportForm({ address }: { address: string }) {
  const [state, setState] = useState<EditionResult | null>(null);
  const [pending, setPending] = useState(false);
  if (state?.ok) return <p className={styles.note}>Thank you. Someone will look at it.</p>;
  return (
    <details className={styles.report}>
      <summary className="textlink">Report this edition</summary>
      <form
        aria-busy={pending}
        action={async (form) => {
          setPending(true);
          setState(await reportEdition(address, String(form.get("reason")), String(form.get("note") ?? "")));
          setPending(false);
        }}
      >
        <fieldset>
          <legend>What is wrong with it?</legend>
          <div className={styles.choices}>
            {REPORT_REASONS.map((r) => (
              <label key={r} className={styles.choice}>
                <input type="radio" name="reason" value={r} required />
                <b>{REPORT_LABEL[r]}</b>
              </label>
            ))}
          </div>
        </fieldset>
        <label className={styles.linkField}>
          <span>Say more, if you like</span>
          <textarea name="note" maxLength={REPORT_NOTE_MAX} rows={3} />
        </label>
        <div className={styles.row}>
          <button type="submit" className="button" disabled={pending}>
            {pending ? "Sending…" : "Send"}
          </button>
        </div>
        <Problem state={state} />
      </form>
    </details>
  );
}

/** Take an edition down, which asks once; or, for the superadmin, bring it back. */
export function Moderate({ address, takenDown, mayRestore }: { address: string; takenDown: boolean; mayRestore: boolean }) {
  const [state, setState] = useState<EditionResult | null>(null);
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const run = async (work: () => Promise<EditionResult>) => {
    setPending(true);
    setState(await work());
    setPending(false);
    setAsking(false);
  };
  if (takenDown) {
    return mayRestore ? (
      <button type="button" className="textlink" disabled={pending} onClick={() => void run(() => restoreEdition(address))}>
        {pending ? "Restoring…" : "Restore this edition"}
      </button>
    ) : null;
  }
  return (
    <div className={styles.moderate}>
      {asking ? (
        <div className={styles.row}>
          <span>Take it down? Only its owner can open it until it is restored.</span>
          <button type="button" className="button" disabled={pending} onClick={() => void run(() => takeDownEdition(address))}>
            {pending ? "Taking it down…" : "Take it down"}
          </button>
          <button type="button" className="textlink" onClick={() => setAsking(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <button type="button" className="textlink" onClick={() => setAsking(true)}>
          Take this edition down
        </button>
      )}
      <Problem state={state} />
    </div>
  );
}
