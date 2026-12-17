"use client";

import { useState } from "react";
import styles from "./CopySampleLink.module.css";

/** What the device did with the link: handed to the share sheet, copied, dismissed (not an error), or left to copy by hand. */
export type Sent = "shared" | "copied" | "dismissed" | "selectable";

/** The ways this device can send a link; each is absent where the browser lacks it or refuses it. */
export type Ways = {
  share?: (data: { title: string; url: string; text?: string }) => Promise<void>;
  writeText?: (text: string) => Promise<void>;
};

const aborted = (error: unknown) => (error as { name?: unknown } | null)?.name === "AbortError";

/** Native share where the device has it, else the clipboard, else the address itself to select. Closing the share sheet is a choice. `text` goes to the share sheet only. */
export async function sendSample(url: string, title: string, ways: Ways, text?: string): Promise<Sent> {
  if (ways.share) {
    try {
      await ways.share({ title, url, ...(text ? { text } : {}) });
      return "shared";
    } catch (error) {
      if (aborted(error)) return "dismissed";
    }
  }
  if (ways.writeText) {
    try {
      await ways.writeText(url);
      return "copied";
    } catch {
      return "selectable";
    }
  }
  return "selectable";
}

/** The link to a sample, sent on a press only. Nothing is offered on load. */
export function CopySampleLink({ url, title, label = "Copy sample link" }: { url: string; title: string; label?: string }) {
  const [sent, setSent] = useState<Sent | null>(null);

  async function press() {
    setSent(
      await sendSample(url, title, {
        share: navigator.share?.bind(navigator),
        writeText: navigator.clipboard?.writeText.bind(navigator.clipboard),
      }),
    );
  }

  return (
    <span className={styles.wrap}>
      <button type="button" className={`textlink ${styles.button}`} onClick={press}>
        {label}
      </button>
      {sent === "copied" ? <span role="status">Link copied.</span> : null}
      {sent === "selectable" ? (
        <span role="status" className={styles.manual}>
          Select the link to copy it:
          <input className={styles.url} readOnly value={url} aria-label="Sample link" onFocus={(e) => e.currentTarget.select()} />
        </span>
      ) : null}
    </span>
  );
}
