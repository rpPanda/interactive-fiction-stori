"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { Options } from "@/components/Options";
import fm from "@/components/FrontMatter.module.css";
import { CANON, LENGTHS, TONES, type Canon, type Length, type Title, type Tone } from "@/lib/catalogue";
import { issueNumber, saveEdition, useEdition } from "@/lib/edition";
import styles from "./note.module.css";

type Props = { slug: string; title: string; length: Length; defaults: Title["defaults"] };

export function NoteForm({ slug, title, length, defaults }: Props) {
  const router = useRouter();
  const edition = useEdition(slug);
  const name = edition?.name;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    saveEdition(slug, {
      tone: data.get("tone") as Tone,
      length: data.get("length") as Length,
      canon: data.get("canon") as Canon,
    });
    issueNumber(slug);
    router.push(`/samples/${slug}/title-page`);
  }

  return (
    <form onSubmit={submit} key={edition === undefined ? "reading" : "read"}>
      <h1 className={fm.heading}>A note on this edition</h1>
      <p className={fm.lede}>
        This edition of {title} is printed once, for {name ? name : "you"}. Set its terms. They hold
        until the last chapter.
      </p>

      <div className={styles.groups}>
        <Options
          name="tone"
          legend="Tone"
          options={TONES.map((t) => ({ value: t, label: t[0].toUpperCase() + t.slice(1) }))}
          defaultValue={edition?.tone ?? defaults.tone}
        />
        <Options
          name="length"
          legend="Length"
          columns={3}
          options={(Object.keys(LENGTHS) as Length[]).map((l) => ({
            value: l,
            label: LENGTHS[l].label,
            detail: `about ${LENGTHS[l].chapters} chapters`,
          }))}
          defaultValue={edition?.length ?? length}
        />
        <Options
          name="canon"
          legend="Canon"
          hint="How closely the story keeps to the source books."
          columns={3}
          options={(Object.keys(CANON) as Canon[]).map((c) => ({ value: c, label: CANON[c] }))}
          defaultValue={edition?.canon ?? defaults.canon}
        />
      </div>

      <div className={fm.actions}>
        <button type="submit" className="button">
          Set this edition
        </button>
        <Link href={`/samples/${slug}/cast`} className="textlink">
          Back to the cast
        </Link>
      </div>
    </form>
  );
}
