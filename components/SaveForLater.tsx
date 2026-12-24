"use client";

import { useState } from "react";
import { saveTitle, unsaveTitle, useSaved } from "@/lib/edition";
import { authClient } from "@/src/auth/client";
import styles from "./Shelf.module.css";

type Props = {
  title: { planId: string; slug: string; title: string; world: { name: string } };
};

export function SaveForLater({ title }: Props) {
  const { data: session, isPending } = authClient.useSession();
  const savedTitles = useSaved();
  const [error, setError] = useState<string | null>(null);

  if (isPending || !session || !savedTitles) return null;

  const saved = savedTitles.some(([planId]) => planId === title.planId);
  function toggle() {
    setError(null);
    if (saved) {
      unsaveTitle(title.planId);
    } else if (!saveTitle(title)) {
      setError("This title could not be saved on this device.");
    }
  }

  return (
    <div className={styles.saveControl}>
      <button
        type="button"
        className={styles.saveButton}
        aria-label={saved ? undefined : `Save for later: ${title.title}`}
        aria-pressed={saved}
        onClick={toggle}
      >
        {saved ? "Saved" : "Save for later"}
      </button>
      {error ? <p className={styles.saveError} role="status">{error}</p> : null}
    </div>
  );
}
