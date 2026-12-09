"use client";

import { useActionState, useRef, useState } from "react";
import a from "../worlds/author.module.css";
import s from "./admin.module.css";
import { invite, promote } from "./actions";

export function InviteForm() {
  const [state, action, pending] = useActionState(invite, null);
  const [copied, setCopied] = useState(false);
  const link = useRef<HTMLElement>(null);

  return (
    <div className={s.stack}>
      <form action={action} className={s.row} aria-busy={pending}>
        <label className={a.field}>
          <span>Email address</span>
          <input name="email" type="email" required maxLength={254} autoComplete="off" autoCapitalize="none" spellCheck={false} className={a.input} />
        </label>
        <button type="submit" className={a.button} disabled={pending}>
          Make a link
        </button>
      </form>
      {state && "error" in state ? (
        <p className={a.problem} role="alert">
          {state.error}
        </p>
      ) : null}
      {state && "link" in state ? (
        <div className={s.made} role="status">
          <p>
            <b>Send this link to {state.email}.</b> It is shown once, works once, and only for that address, for seven days. Making another for the same address replaces it.
          </p>
          <div className={s.row}>
            <code ref={link} className={s.link} aria-label={`Invitation link for ${state.email}`}>
              {state.link}
            </code>
            <button
              type="button"
              className={a.button}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(state.link);
                  setCopied(true);
                } catch {
                  window.getSelection()?.selectAllChildren(link.current!);
                }
              }}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function PromoteForm() {
  const [state, action, pending] = useActionState(promote, null);
  return (
    <div className={s.stack}>
      <form action={action} className={s.row} aria-busy={pending}>
        <label className={a.field}>
          <span>Reader’s email address</span>
          <input name="email" type="email" required maxLength={254} autoComplete="off" autoCapitalize="none" spellCheck={false} className={a.input} />
        </label>
        <button type="submit" className={a.button} disabled={pending}>
          Make an author
        </button>
      </form>
      {state && "error" in state ? (
        <p className={a.problem} role="alert">
          {state.error}
        </p>
      ) : null}
      {state && "done" in state ? <p className={a.hint} role="status">{state.done}</p> : null}
    </div>
  );
}
