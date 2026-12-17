"use client";

import { useState, useSyncExternalStore } from "react";
import { sendSample, type Sent } from "@/app/t/[slug]/CopySampleLink";
import { EDITION_WHO_CAN_READ } from "@/src/publishing/messages";
import { REPORT_LABEL, REPORT_NOTE_MAX, REPORT_REASONS } from "@/src/publishing/visibility";
import { reportEdition, restoreEdition, setGuestEditionAccess, shareEdition, takeDownEdition, type EditionResult } from "./actions";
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

/** The owner's choice of who can read the edition, and the link to send once it is open. */
export function ShareControl({
  storyId,
  current,
  publicId,
  worldOpen,
  title,
  optedIn,
}: {
  storyId: string;
  current: string;
  publicId: string | null;
  worldOpen: boolean;
  title: string | null;
  optedIn: boolean;
}) {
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
          {EDITION_WHO_CAN_READ.map((o) => (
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
          {optedIn ? (
            <ShareLink link={link} title={title ?? "this story"} />
          ) : (
            <button type="button" className="textlink" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false))}>
              {copied ? "Copied" : "Copy"}
            </button>
          )}
        </div>
      ) : null}
      <p className={styles.note}>It shows your chapters and the turns you took. It never shows your name.</p>
      <Problem state={state} />
    </form>
  );
}

/**
 * An offered edition's link, sent the G1 way: the share sheet with the suggested words where the device has one, else a copy, else
 * the address to select. Opening the sheet is not a share delivered, so nothing here says one was.
 */
function ShareLink({ link, title }: { link: string; title: string }) {
  const [sent, setSent] = useState<Sent | null>(null);
  const press = async () =>
    setSent(
      await sendSample(
        link,
        title,
        { share: navigator.share?.bind(navigator), writeText: navigator.clipboard?.writeText.bind(navigator.clipboard) },
        `I finished ${title}. What would you have done?`,
      ),
    );
  return (
    <span>
      <button type="button" className="textlink" onClick={() => void press()}>
        Share link
      </button>
      {sent === "copied" ? <span role="status">Link copied.</span> : null}
      {sent === "selectable" ? <span role="status">Select the link above to copy it.</span> : null}
    </span>
  );
}

/** The owner's separate consent for a signed-out reader, after reviewing the exact edition shown above. */
export function GuestEditionControl({
  storyId,
  active,
  hasConsent,
  eligible,
}: {
  storyId: string;
  active: boolean;
  hasConsent: boolean;
  eligible: boolean;
}) {
  const enabled = active;
  const stored = hasConsent;
  const [reviewed, setReviewed] = useState(false);
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<EditionResult | null>(null);
  const canGrant = eligible && !enabled;
  const canClear = stored && !enabled && !eligible;
  const actionEnabled = enabled || canGrant || canClear;
  const label = enabled ? "Turn off signed-out reading" : canClear ? "Clear saved consent" : "Allow anyone with the link to read";

  const save = async () => {
    const allow = !enabled && !canClear;
    setPending(true);
    const result = await setGuestEditionAccess(storyId, allow, reviewed);
    setPending(false);
    setState(result);
    if (result.ok) {
      setReviewed(false);
    }
  };

  return (
    <section className={styles.guest} aria-busy={pending}>
      <h3>Signed-out readers</h3>
      <p>Anyone with this link can read the whole book, including your choices.</p>
      <p className={styles.note}>
        Review the complete edition above first. The printed-for name and account details are not shown, but personal details written into the story remain visible.
      </p>
      {!enabled && eligible ? (
        <label className={styles.review}>
          <input type="checkbox" checked={reviewed} onChange={(event) => setReviewed(event.currentTarget.checked)} />
          <span>I have reviewed this edition and want anyone with its link to read it.</span>
        </label>
      ) : null}
      <div className={styles.row}>
        <button type="button" className={enabled ? "textlink" : "button"} disabled={pending || !actionEnabled || (canGrant && !reviewed)} onClick={() => void save()}>
          {pending ? "Saving…" : label}
        </button>
        {state?.ok ? <span className={styles.note}>{enabled ? "Signed-out reading is on." : "Signed-out reading is off."}</span> : null}
      </div>
      {!eligible && !enabled ? (
        <p className={styles.note}>Available only for a finished public edition in a public world rated for everyone, marked ready and built from rights-confirmed books.</p>
      ) : null}
      <Problem state={state} />
    </section>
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
