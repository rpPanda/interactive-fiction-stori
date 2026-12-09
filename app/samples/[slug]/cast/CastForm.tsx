"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import type { CastMember, Title } from "@/lib/catalogue";
import { saveEdition, useEdition, type Edition } from "@/lib/edition";
import fm from "@/components/FrontMatter.module.css";
import styles from "./cast.module.css";

type Props = {
  slug: string;
  cast: CastMember[];
  seat: string;
  suggestion: Title["suggestion"];
};

type Fields = { name: string; background: string; want: string; flaw: string };

const BLANKS: { key: keyof Fields; caption: string; placeholder: string; size: "large" | "regular" }[] = [
  { key: "name", caption: "Your name, as it will be printed", placeholder: "Your name", size: "large" },
  { key: "background", caption: "Where you come from", placeholder: "a background", size: "regular" },
  { key: "want", caption: "What you want", placeholder: "a want", size: "regular" },
  { key: "flaw", caption: "What undoes you", placeholder: "a flaw", size: "regular" },
];

export function CastForm(props: Props) {
  const edition = useEdition(props.slug);
  // Remount once the browser's copy has been read, so the blanks start from it.
  return <CastFields key={edition === undefined ? "reading" : "read"} {...props} edition={edition ?? null} />;
}

function CastFields({ slug, cast, seat, suggestion, edition }: Props & { edition: Edition | null }) {
  const router = useRouter();
  const nameRef = useRef<HTMLInputElement>(null);
  const [fields, setFields] = useState<Fields>({
    name: edition?.name ?? "",
    background: edition?.background ?? "",
    want: edition?.want ?? "",
    flaw: edition?.flaw ?? "",
  });
  const [nameError, setNameError] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const name = fields.name.trim();
    if (!name) {
      setNameError(true);
      nameRef.current?.focus();
      return;
    }
    saveEdition(slug, {
      name,
      background: fields.background.trim(),
      want: fields.want.trim(),
      flaw: fields.flaw.trim(),
    });
    router.push(`/samples/${slug}/note`);
  }

  return (
    <form onSubmit={submit} noValidate>
      <h1 className={fm.heading}>Cast</h1>
      <p className={fm.lede}>Write yourself into the cast. The story is told from your seat.</p>

      <ol className={styles.list}>
        {cast.map((c) => (
          <li key={c.name} className={styles.row}>
            <span className={styles.name}>{c.name}</span>
            <span className={styles.part}>
              {c.part}
              {c.invented ? <span className={styles.invented}>, new to this story</span> : null}
            </span>
          </li>
        ))}
        <li className={styles.you}>
          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>
              <span className={styles.name}>And you</span>
              <span className={styles.part}>{seat}</span>
            </legend>
            <div className={styles.blanks}>
              {BLANKS.map((b) => {
                const id = `cast-${b.key}`;
                const isName = b.key === "name";
                const onChange = (value: string) => {
                  setFields((f) => ({ ...f, [b.key]: value }));
                  if (isName && value.trim()) setNameError(false);
                };
                return (
                  <div key={b.key} className={styles.blank} data-size={b.size}>
                    {isName ? (
                      <input
                        ref={nameRef}
                        id={id}
                        className={styles.input}
                        value={fields.name}
                        placeholder={b.placeholder}
                        autoComplete="off"
                        maxLength={60}
                        aria-invalid={nameError || undefined}
                        aria-describedby={nameError ? "cast-name-error" : undefined}
                        onChange={(e) => onChange(e.target.value)}
                      />
                    ) : (
                      <textarea
                        id={id}
                        className={styles.input}
                        rows={1}
                        value={fields[b.key]}
                        placeholder={b.placeholder}
                        maxLength={120}
                        onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, " "))}
                      />
                    )}
                    {isName && nameError ? (
                      <p id="cast-name-error" className={styles.error}>
                        Write a name first. It is printed on the title page.
                      </p>
                    ) : null}
                    <label htmlFor={id} className={styles.caption}>
                      {b.caption}
                      {isName ? "" : ", optional"}
                    </label>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              className="textlink"
              onClick={() => {
                setFields(suggestion);
                setNameError(false);
              }}
            >
              Suggest someone for me
            </button>
          </fieldset>
        </li>
      </ol>

      <p className={styles.note}>Anything you leave blank, the story decides as it goes.</p>

      <div className={fm.actions}>
        <button type="submit" className="button">
          Continue to the note on this edition
        </button>
        <Link href={`/samples/${slug}`} className="textlink">
          Back to the back cover
        </Link>
      </div>
    </form>
  );
}
