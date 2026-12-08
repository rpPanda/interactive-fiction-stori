"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type { WorldId } from "@/lib/catalogue";
import {
  checkLook,
  CHOICE_MARKS,
  CLOSES,
  contrast,
  CONTRAST_PAIRS,
  FONTS,
  fontByFamily,
  LookSchema,
  MIN_CONTRAST,
  PLATE_FRAMES,
  platePrompt,
  type Look,
} from "@/lib/look";
import { clearDraft, PUBLISHED, saveDraft, useDraft } from "@/lib/looks";
import { Candidates, type DraftedLooks } from "./Candidates";
import styles from "./looks.module.css";

const COLOR_LABELS: Record<keyof Look["colors"], { label: string; detail: string }> = {
  ground: { label: "Page", detail: "The ground the story is printed on" },
  leaf: { label: "Journal", detail: "The journal’s leaf, and a choice under the pointer" },
  ink: { label: "Ink", detail: "Text, headings and strong rules" },
  ink2: { label: "Secondary ink", detail: "Risks, captions and notes" },
  hair: { label: "Hairlines", detail: "Rules between choices and sections" },
};

const CHOICE_LABELS: Record<(typeof CHOICE_MARKS)[number], string> = {
  ledger: "Numbered block",
  cameo: "Cut oval",
  rule: "Rules only",
};
const CLOSE_LABELS: Record<(typeof CLOSES)[number], string> = {
  "double-rule": "Thick and thin rule",
  oval: "An oval",
  rule: "A rule",
};
const FRAME_LABELS: Record<(typeof PLATE_FRAMES)[number], string> = { ruled: "Ruled frame", bare: "No frame" };
const BLEND_LABELS: Record<Look["plate"]["blend"], string> = {
  multiply: "Printed into the page",
  normal: "As drawn",
};

const CATEGORY_ORDER = ["serif", "old-style", "didone", "slab", "sans", "inscriptional", "condensed", "deco", "western", "blackletter", "uncial"];

function fontOptions(role: "heading" | "body") {
  const groups = new Map<string, string[]>();
  for (const f of FONTS.filter((x) => x.roles.includes(role))) {
    groups.set(f.category, [...(groups.get(f.category) ?? []), f.family]);
  }
  return [...groups.entries()].sort((a, b) => CATEGORY_ORDER.indexOf(a[0]) - CATEGORY_ORDER.indexOf(b[0]));
}

type Props = {
  world: WorldId;
  worldName: string;
  sampleSlug: string;
  places: { name: string; subject: string }[];
  otherWorlds: { id: WorldId; name: string }[];
  drafts: DraftedLooks | null;
  canDraft: boolean;
};

// While a drafted look is previewed it is the draft, so the reading page shows it; the builder's
// own draft waits here and comes back if they go back, or if the tab closed mid-preview.
const STASH = "eoo:look-stash:";

function readStash(world: WorldId): { own: unknown } | null {
  try {
    const raw = window.localStorage.getItem(STASH + world);
    return raw ? (JSON.parse(raw) as { own: unknown }) : null;
  } catch {
    return null;
  }
}

function writeStash(world: WorldId, own: unknown) {
  try {
    window.localStorage.setItem(STASH + world, JSON.stringify({ own }));
  } catch {}
}

function dropStash(world: WorldId) {
  try {
    window.localStorage.removeItem(STASH + world);
  } catch {}
}

function restoreOwn(world: WorldId) {
  const stash = readStash(world);
  dropStash(world);
  if (!stash) return;
  if (stash.own) saveDraft(world, stash.own);
  else clearDraft(world);
}

export function LookEditor({ world, worldName, sampleSlug, places, otherWorlds, drafts, canDraft }: Props) {
  const stored = useDraft(world);
  const published = PUBLISHED[world];
  const parsed = stored ? LookSchema.safeParse(stored) : null;
  const look: Look = parsed?.success ? parsed.data : published;
  const isDraft = Boolean(parsed?.success);
  const { problems } = checkLook(look);
  const [device, setDevice] = useState<"laptop" | "phone">("laptop");
  const [copied, setCopied] = useState(false);
  const [previewing, setPreviewing] = useState<number | null>(null);
  const [own, setOwn] = useState<{ look: Look; isDraft: boolean } | null>(null);

  useEffect(() => restoreOwn(world), [world]);

  function preview(index: number) {
    const candidate = drafts?.candidates[index];
    if (!candidate) return;
    if (previewing === null) {
      writeStash(world, stored ?? null);
      setOwn({ look, isDraft });
    }
    setPreviewing(index);
    setCopied(false);
    saveDraft(world, candidate.look);
  }

  function back() {
    if (previewing === null) return;
    setPreviewing(null);
    setOwn(null);
    restoreOwn(world);
  }

  /** Keeps the previewed look as the draft. Editing a previewed look does the same. */
  function keep() {
    dropStash(world);
    setPreviewing(null);
    setOwn(null);
  }

  function edit(change: (l: Look) => Look) {
    if (previewing !== null) keep();
    setCopied(false);
    saveDraft(world, change(structuredClone(look)));
  }

  async function copy() {
    await navigator.clipboard.writeText(JSON.stringify(look, null, 2));
    setCopied(true);
  }

  if (stored === undefined) return <main className={styles.layout} />;

  const head = fontByFamily(look.heading.family);
  const headWeights = (head?.faces ?? []).filter((f) => !f.italic).map((f) => f.weight);

  return (
    <main className={styles.layout}>
      <div className={styles.controls}>
        <h1 className={styles.heading}>The look of {worldName}</h1>
        <p className={styles.lede}>
          How this world’s pages are printed: its paper, inks, type and marks. A world builder sets it;
          readers cannot change it.
        </p>
        <p className={styles.status}>
          {previewing !== null ? (
            <>
              <strong>Previewing the drafted look “{look.name}”.</strong> Editing it starts your draft from it.
            </>
          ) : isDraft ? (
            <>
              <strong>Draft “{look.name}”.</strong> Published: “{published.name}”.
            </>
          ) : (
            <>
              <strong>Published look “{published.name}”.</strong> Any change starts a draft.
            </>
          )}
        </p>

        <Candidates
          world={world}
          current={own?.look ?? look}
          ownIsDraft={own?.isDraft ?? isDraft}
          drafts={drafts}
          previewing={previewing}
          canDraft={canDraft}
          onPreview={preview}
          onBack={back}
          onStart={keep}
        />

        <div className={styles.checks} role="status" aria-live="polite">
          {problems.length ? (
            <>
              <p className={styles.checksHeading}>Not readable enough to publish yet</p>
              <ul>
                {problems.map((p) => (
                  <li key={p.field + p.message}>{p.message}</li>
                ))}
              </ul>
              <p className={styles.note}>The preview keeps the published look until these pass.</p>
            </>
          ) : (
            <p className={styles.checksHeading}>Passes the reading checks</p>
          )}
        </div>

        <Section title="Name">
          <label className={styles.field}>
            <span className="visually-hidden">Name of the look</span>
            <input
              className={styles.blank}
              value={look.name}
              maxLength={40}
              onChange={(e) => edit((l) => ({ ...l, name: e.target.value }))}
            />
          </label>
        </Section>

        <Section title="Paper and inks">
          <ul className={styles.colors}>
            {(Object.keys(COLOR_LABELS) as (keyof Look["colors"])[]).map((key) => (
              <li key={key}>
                <label className={styles.colorRow}>
                  <input
                    type="color"
                    className={styles.swatch}
                    value={look.colors[key]}
                    onChange={(e) => edit((l) => ({ ...l, colors: { ...l.colors, [key]: e.target.value } }))}
                  />
                  <span>
                    <span className={styles.label}>{COLOR_LABELS[key].label}</span>
                    <span className={styles.detail}>
                      {COLOR_LABELS[key].detail} · {look.colors[key]}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <table className={styles.contrast}>
            <caption className="visually-hidden">Contrast of each ink on its ground</caption>
            <tbody>
              {CONTRAST_PAIRS.map((p) => {
                const ratio = contrast(look.colors[p.fg], look.colors[p.bg]);
                return (
                  <tr key={p.label}>
                    <th scope="row">{p.label}</th>
                    <td>{ratio.toFixed(1)}:1</td>
                    <td>{ratio >= MIN_CONTRAST ? "passes" : `needs ${MIN_CONTRAST}:1`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Section>

        <Section title="Headings">
          <Select
            label="Face"
            value={look.heading.family}
            groups={fontOptions("heading")}
            onChange={(family) =>
              edit((l) => {
                const weights = (fontByFamily(family)?.faces ?? []).filter((f) => !f.italic).map((f) => f.weight);
                const weight = weights.includes(l.heading.weight) ? l.heading.weight : weights.at(-1) ?? 400;
                return { ...l, heading: { ...l.heading, family, weight } };
              })
            }
          />
          <label className={styles.field}>
            <span className={styles.label}>Weight</span>
            <select
              className={styles.blank}
              value={look.heading.weight}
              onChange={(e) => edit((l) => ({ ...l, heading: { ...l.heading, weight: Number(e.target.value) } }))}
            >
              {headWeights.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </label>
          <Slider
            label="Letter spacing"
            value={look.heading.tracking}
            min={-0.04}
            max={0.1}
            step={0.005}
            format={(v) => `${v.toFixed(3)} em`}
            onChange={(tracking) => edit((l) => ({ ...l, heading: { ...l.heading, tracking } }))}
          />
        </Section>

        <Section title="Running text">
          <Select
            label="Face"
            value={look.body.family}
            groups={fontOptions("body")}
            onChange={(family) => edit((l) => ({ ...l, body: { ...l.body, family } }))}
          />
          <Slider
            label="Size"
            value={look.body.size}
            min={1}
            max={1.375}
            step={0.0625}
            format={(v) => `${Math.round(v * 16)} px`}
            onChange={(size) => edit((l) => ({ ...l, body: { ...l.body, size } }))}
          />
          <Slider
            label="Line spacing"
            value={look.body.leading}
            min={1.4}
            max={1.85}
            step={0.02}
            format={(v) => v.toFixed(2)}
            onChange={(leading) => edit((l) => ({ ...l, body: { ...l.body, leading } }))}
          />
          <Slider
            label="Line length"
            value={look.body.measure}
            min={24}
            max={36}
            step={0.5}
            format={(v) => `${v} em`}
            onChange={(measure) => edit((l) => ({ ...l, body: { ...l.body, measure } }))}
          />
        </Section>

        <Section title="Marks">
          <Choices
            legend="How a choice is marked"
            value={look.marks.choice}
            options={CHOICE_LABELS}
            onChange={(choice) => edit((l) => ({ ...l, marks: { ...l.marks, choice } }))}
          />
          <Choices
            legend="How a chapter closes"
            value={look.marks.close}
            options={CLOSE_LABELS}
            onChange={(close) => edit((l) => ({ ...l, marks: { ...l.marks, close } }))}
          />
          <Choices
            legend="Plates"
            value={look.marks.plateFrame}
            options={FRAME_LABELS}
            onChange={(plateFrame) => edit((l) => ({ ...l, marks: { ...l.marks, plateFrame } }))}
          />
          <Choices
            legend="How a plate meets the page"
            value={look.plate.blend}
            options={BLEND_LABELS}
            onChange={(blend) => edit((l) => ({ ...l, plate: { ...l.plate, blend } }))}
          />
        </Section>

        <Section title="Art direction for plates">
          <label className={styles.field}>
            <span className={styles.detail}>
              Every plate’s prompt starts with this. Name a medium and its inks; never a living illustrator.
            </span>
            <textarea
              className={styles.area}
              rows={7}
              maxLength={900}
              value={look.plate.direction}
              onChange={(e) => edit((l) => ({ ...l, plate: { ...l.plate, direction: e.target.value } }))}
            />
          </label>
          <details className={styles.prompts}>
            <summary>The prompt for each place ({places.length})</summary>
            <ul>
              {places.map((p) => (
                <li key={p.name}>
                  <span className={styles.label}>{p.name}</span>
                  <p>{platePrompt(look, p.subject)}</p>
                </li>
              ))}
            </ul>
          </details>
          <p className={styles.note}>Plates are drawn again from these prompts when a look is published.</p>
        </Section>

        <div className={styles.actions}>
          <button type="button" className="button" onClick={copy} disabled={problems.length > 0}>
            Copy the look record
          </button>
          {isDraft && previewing === null ? (
            <button type="button" className="textlink" onClick={() => clearDraft(world)}>
              Discard the draft
            </button>
          ) : null}
          <p className={styles.note} role="status">
            {copied
              ? "Copied. Publishing comes with world storage; until then the record is published by hand."
              : problems.length
                ? "The record can be copied once the checks pass."
                : null}
          </p>
        </div>

        <p className={styles.note}>
          Other worlds:{" "}
          {otherWorlds.map((w) => (
            <Link key={w.id} href={`/looks/${w.id}`}>
              {w.name}
            </Link>
          ))}
        </p>
      </div>

      <div className={styles.preview}>
        <div className={styles.previewBar}>
          <span className={styles.label}>Preview</span>
          <div className={styles.segmented} role="group" aria-label="Preview size">
            {(["laptop", "phone"] as const).map((d) => (
              <button key={d} type="button" aria-pressed={device === d} onClick={() => setDevice(d)}>
                {d === "laptop" ? "Laptop" : "Phone"}
              </button>
            ))}
          </div>
          <Link href={`/t/${sampleSlug}/read?preview=draft`} className="textlink" target="_blank">
            Open in a new tab
          </Link>
        </div>
        <iframe
          className={styles.frame}
          data-device={device}
          title={`Preview of the ${worldName} reading page`}
          src={`/t/${sampleSlug}/read?preview=draft`}
        />
      </div>
    </main>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <h2 className={styles.sectionHeading}>{title}</h2>
      {children}
    </section>
  );
}

function Select({
  label,
  value,
  groups,
  onChange,
}: {
  label: string;
  value: string;
  groups: [string, string[]][];
  onChange: (v: string) => void;
}) {
  return (
    <label className={styles.field}>
      <span className={styles.label}>{label}</span>
      <select
        className={styles.blank}
        value={value}
        style={{ fontFamily: `"${value}", serif` }}
        onChange={(e) => onChange(e.target.value)}
      >
        {groups.map(([category, families]) => (
          <optgroup key={category} label={category}>
            {families.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <label className={styles.field}>
      <span className={styles.sliderHead}>
        <span className={styles.label}>{label}</span>
        <span className={styles.value}>{format(value)}</span>
      </span>
      <input
        type="range"
        className={styles.range}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

function Choices<T extends string>({
  legend,
  value,
  options,
  onChange,
}: {
  legend: string;
  value: T;
  options: Record<T, string>;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className={styles.choiceGroup}>
      <legend className={styles.label}>{legend}</legend>
      <div className={styles.choiceRow}>
        {(Object.keys(options) as T[]).map((k) => (
          <label key={k} className={styles.option}>
            <input
              type="radio"
              name={legend}
              checked={value === k}
              onChange={() => onChange(k)}
              className={styles.radio}
            />
            {options[k]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
