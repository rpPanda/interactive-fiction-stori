"use client";

import { useActionState, useState } from "react";
import { deleteKey, saveKey, testKey, type Status } from "./actions";
import styles from "./settings.module.css";

export function Message({ status }: { status: Status }) {
  return (
    <p className={styles.message} role="status">
      {status?.message}
    </p>
  );
}

export function KeyForm({ providers, defaultProvider, replacing }: { providers: { id: string; label: string }[]; defaultProvider: string; replacing: boolean }) {
  const [status, action, pending] = useActionState(saveKey, null);
  // The password input carries no name, so a native submit before the page is live cannot put a key into a URL or a body; the value travels in a hidden field once the page is.
  const [typed, setTyped] = useState("");
  return (
    <form action={action} className={styles.form}>
      <div className={styles.field}>
        <label htmlFor="provider">Provider</label>
        <select key={defaultProvider} id="provider" name="provider" className={styles.select} defaultValue={defaultProvider}>
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </div>
      <div className={styles.field}>
        <label htmlFor="apiKey">{replacing ? "New key" : "Key"}</label>
        <input
          id="apiKey"
          type="password"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          className={styles.input}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={256}
          required
          data-1p-ignore
          data-lpignore="true"
        />
        <input type="hidden" name="apiKey" value={typed} />
      </div>
      <div className={styles.actions}>
        <button type="submit" className="button" disabled={pending}>
          {replacing ? "Replace key" : "Save key"}
        </button>
      </div>
      <Message status={status} />
    </form>
  );
}

export function TestKey() {
  const [status, action, pending] = useActionState(testKey, null);
  return (
    <form action={action} className={styles.inline}>
      <button type="submit" className="textlink" disabled={pending}>
        {pending ? "Testing…" : "Test this key"}
      </button>
      <Message status={status} />
    </form>
  );
}

/** What can be done with a saved key: deleting is always offered, testing only when the key can be opened. */
export function KeyActions({ readable }: { readable: boolean }) {
  return (
    <div className={styles.row}>
      {readable ? <TestKey /> : null}
      <DeleteKey />
    </div>
  );
}

/** Two steps without scripts: opening the details is the first, the second button is the delete. */
export function DeleteKey() {
  const [status, action, pending] = useActionState(deleteKey, null);
  return (
    <details className={styles.confirm}>
      <summary className="textlink">Delete this key</summary>
      <form action={action}>
        <p>
          This removes the saved key from our server. Anything of yours still being written then runs on the site’s own key, within the
          site’s own limits.
        </p>
        <button type="submit" className="button" disabled={pending}>
          Yes, delete my key
        </button>
        <Message status={status} />
      </form>
    </details>
  );
}
