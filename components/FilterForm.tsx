"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useTransition, type ReactNode } from "react";
import styles from "./Shelf.module.css";

const TYPING_MS = 300;

/** The address the form asks for: the fields that say something. */
function hrefOf(form: HTMLFormElement): string {
  const params = new URLSearchParams();
  for (const [name, value] of new FormData(form)) {
    // Matching any is what a match means when the address does not say.
    if (typeof value === "string" && value.trim() && !(name.endsWith("Match") && value === "any")) params.append(name, value.trim());
  }
  return `/?${params}`;
}

/** Sets every field to what the address says. */
function follow(form: HTMLFormElement, applied: string): void {
  const params = new URLSearchParams(applied.slice(applied.indexOf("?")));
  for (const field of form.elements) {
    if (field instanceof HTMLSelectElement) {
      // Any or all only counts once there is something to match (moodMatch for moods); until then the box keeps what was picked.
      const match = field.name.endsWith("Match");
      if (!match || params.has(field.name.replace("Match", "s"))) field.value = params.get(field.name) ?? (match ? "any" : "");
    } else if (field instanceof HTMLInputElement && field.type !== "hidden") {
      if (field.type === "checkbox" || field.type === "radio") field.checked = params.getAll(field.name).includes(field.value);
      else if (field.value.trim() !== (params.get(field.name) ?? "")) field.value = params.get(field.name) ?? "";
    }
  }
}

/**
 * The shelf's filters, applied as they are chosen (typing, after a pause) without leaving the page: the address changes, the covers
 * change with it, and everything else stays as it was. `applied` is the address of the filters in use, which the fields follow when a filter
 * is removed or the reader goes back.
 */
export function FilterForm({ applied, label, children }: { applied: string; label: string; children: ReactNode }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const typing = useRef<number | undefined>(undefined);
  const [pending, startTransition] = useTransition();

  const apply = useCallback(
    (how: "push" | "replace") => {
      window.clearTimeout(typing.current);
      typing.current = undefined;
      const href = hrefOf(form.current!);
      startTransition(() => router[how](href, { scroll: false }));
    },
    [router],
  );

  useEffect(() => () => window.clearTimeout(typing.current), []);

  useEffect(() => {
    // An answer the reader has already moved on from must not undo what they chose since.
    if (pending || typing.current !== undefined) return;
    follow(form.current!, applied);
  }, [applied, pending]);

  return (
    <form
      ref={form}
      className={styles.filterForm}
      action="/"
      method="get"
      aria-label={label}
      data-pending={pending || undefined}
      onChange={(event) => {
        const field = event.target as EventTarget;
        if (!(field instanceof HTMLInputElement) || field.type !== "search") return apply("push");
        window.clearTimeout(typing.current);
        typing.current = window.setTimeout(() => apply("replace"), TYPING_MS);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        apply("replace");
      }}
    >
      {children}
      {/* Not shown: it lets Enter apply what is typed at once. */}
      <button type="submit" hidden />
    </form>
  );
}
