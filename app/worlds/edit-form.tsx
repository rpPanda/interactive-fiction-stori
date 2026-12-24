"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { edit, type EditResult } from "./actions";
import s from "./viewer.module.css";

type Hidden = Record<string, string | string[] | undefined>;

function HiddenFields({ fields }: { fields: Hidden }) {
  return Object.entries(fields).flatMap(([name, value]) =>
    value === undefined ? [] : (Array.isArray(value) ? value : [value]).map((v, i) => <input key={`${name}${i}`} type="hidden" name={name} value={v} />),
  );
}

/** What the last submission did: an error, a preview to confirm, or the edit with its Undo. */
function Status({ state, intent, onCancel }: { state: EditResult; intent?: string; onCancel: () => void }) {
  if (!state) return null;
  if (state.ok === false) {
    return (
      <p className={s.status} role="alert">
        <strong>Not saved.</strong> {state.error}
      </p>
    );
  }
  if (state.ok === "preview") {
    return (
      <div className={s.preview} aria-live="polite">
        <p>
          <strong>{state.message}?</strong>
        </p>
        {state.effects.length ? (
          <ul className={s.effects}>
            {state.effects.map((e) => (
              <li key={e.entityId}>
                <span>{e.name}</span>
                <span className={s.num}>
                  {e.before} → {e.after} mentions
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <input type="hidden" name="confirmOp" value={state.op} />
        <input type="hidden" name="confirmSeq" value={state.seq} />
        <div className={s.actions}>
          <button type="submit" name="intent" value={intent} className={s.button} autoFocus>
            Confirm
          </button>
          <button type="button" className={s.textButton} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    );
  }
  return (
    <p className={s.status} aria-live="polite">
      {state.message}.{" "}
      {state.href ? (
        <Link href={state.href} className={s.link}>
          Open it
        </Link>
      ) : null}{" "}
      {state.undoSeq ? (
        <>
          <input type="hidden" name="seq" value={state.undoSeq} />
          <button type="submit" name="intent" value="undo" className={s.textButton}>
            Undo
          </button>
        </>
      ) : null}
    </p>
  );
}

function useEdit() {
  const [state, action, pending] = useActionState(edit, null);
  const [dismissed, setDismissed] = useState<EditResult>(null);
  return { state: state === dismissed ? null : state, raw: state, action, pending, dismiss: () => setDismissed(state) };
}

/** A form that is always open: adding a name, removing one, accepting a passage. */
export function ActionForm({ fields, children, className, intent }: { fields: Hidden; children: ReactNode; className?: string; intent?: string }) {
  const { state, action, pending, dismiss } = useEdit();
  return (
    <form action={action} className={className} aria-busy={pending}>
      <HiddenFields fields={fields} />
      <fieldset disabled={pending} className={s.plain}>
        {children}
      </fieldset>
      <Status state={state} intent={intent} onCancel={dismiss} />
    </form>
  );
}

/**
 * Shows `view`, and an Edit button that turns it into `children` (the fields) with Save and Cancel in place.
 * Closes on a saved edit and leaves its line with Undo.
 */
export function Editable({
  fields,
  intent,
  view,
  children,
  label = "Edit",
  save = "Save",
  className,
}: {
  fields: Hidden;
  intent: string;
  view: ReactNode;
  children: ReactNode;
  label?: string;
  save?: string;
  className?: string;
}) {
  const { state, raw, action, pending, dismiss } = useEdit();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(raw);
  const editRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const fieldsRef = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  const previewing = state?.ok === "preview";
  const wasPreviewing = useRef(false);
  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      fieldsRef.current?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea")?.focus();
    } else if (wasOpen.current) {
      wasOpen.current = false;
      editRef.current?.focus();
    }
  }, [open]);
  useEffect(() => {
    if (wasPreviewing.current && !previewing && open) saveRef.current?.focus();
    wasPreviewing.current = previewing;
  }, [previewing, open]);
  if (raw !== seen) {
    setSeen(raw);
    if (raw?.ok === true) setOpen(false);
  }
  return (
    <form action={action} className={`${s.editable} ${className ?? ""}`} aria-busy={pending}>
      <HiddenFields fields={fields} />
      {open ? (
        // While a preview is showing, the fields it was made from are locked: Confirm applies what was previewed.
        <fieldset disabled={pending || state?.ok === "preview"} className={s.plain}>
          <div ref={fieldsRef} className={s.fields}>{children}</div>
          {state?.ok === "preview" ? null : (
            <div className={s.actions}>
              <button ref={saveRef} type="submit" name="intent" value={intent} className={s.button}>
                {pending ? "Saving…" : save}
              </button>
              <button
                type="button"
                className={s.textButton}
                onClick={() => {
                  setOpen(false);
                  dismiss();
                }}
              >
                Cancel
              </button>
            </div>
          )}
        </fieldset>
      ) : (
        <div className={s.viewRow}>
          <div>{view}</div>
          <button ref={editRef} type="button" className={s.textButton} onClick={() => setOpen(true)}>
            {label}
          </button>
        </div>
      )}
      <Status state={state} intent={intent} onCancel={dismiss} />
    </form>
  );
}
