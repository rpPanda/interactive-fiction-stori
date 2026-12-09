"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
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
  type Look,
} from "@/lib/look";
import { clearDraft, saveDraft, useDraft } from "@/lib/looks";
import { plateInstruction, type Era, type PlateSubject } from "@/lib/plate-prompt";
import type { Rating } from "@/src/world/operations";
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
  /** The look the world wears now: the one its log records, else the published file. */
  published: Look;
  sampleSlug: string;
  /** What the world's real pictures are drawn from, so the prompts below are the ones that would be sent; with `sample`, written examples because the world has no built places. */
  plateContext: { rating: Rating; era: Era; subjects: PlateSubject[]; sample: boolean };
  otherWorlds: { id: WorldId; name: string }[];
  drafts: DraftedLooks | null;
  canDraft: boolean;
};

// While a drafted look is previewed it is the draft, so the reading page shows it. The builder's
// own draft is set aside in the browser, shared by the world's editor tabs: going back or leaving
// the editor puts it back; starting from the drafted look, or any edit, drops it.
const OWN = "eoo:look-own:";
const OWN_CHANGE = "eoo:look-own-change";

function subscribeAside(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(OWN_CHANGE, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(OWN_CHANGE, onChange);
  };
}

function rawAside(world: WorldId) {
  try {
    return window.localStorage.getItem(OWN + world) ?? "";
  } catch {
    return "";
  }
}

function setAside(world: WorldId): { stored: unknown } | null {
  try {
    const raw = rawAside(world);
    return raw ? (JSON.parse(raw) as { stored: unknown }) : null;
  } catch {
    return null;
  }
}

function putAside(world: WorldId, stored: unknown): { stored: unknown } | null {
  const existing = setAside(world);
  if (existing) return existing;
  try {
    window.localStorage.setItem(OWN + world, JSON.stringify({ stored }));
  } catch {}
  window.dispatchEvent(new Event(OWN_CHANGE));
  return setAside(world);
}

function dropAside(world: WorldId) {
  try {
    window.localStorage.removeItem(OWN + world);
  } catch {}
  window.dispatchEvent(new Event(OWN_CHANGE));
}

function putBack(world: WorldId) {
  const own = setAside(world);
  dropAside(world);
  if (!own) return;
  if (own.stored) saveDraft(world, own.stored);
  else clearDraft(world);
}

/** The look a set-aside draft stands for: the draft if it is a look, else the published one. */
function ownLook(published: Look, stored: unknown) {
  const parsed = stored ? LookSchema.safeParse(stored) : null;
  return parsed?.success ? { look: parsed.data, isDraft: true } : { look: published, isDraft: false };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type Preview = { look: Look; own: { look: Look; isDraft: boolean } };

export function LookEditor({ world, worldName, published, sampleSlug, plateContext, otherWorlds, drafts, canDraft }: Props) {
  const stored = useDraft(world);
  const parsed = stored ? LookSchema.safeParse(stored) : null;
  const look: Look = parsed?.success ? parsed.data : published;
  const isDraft = Boolean(parsed?.success);
  const { problems } = checkLook(look);
  const [device, setDevice] = useState<"laptop" | "phone">("laptop");
  const [copied, setCopied] = useState(false);
  const [started, setStarted] = useState<Preview | null>(null);
  // A preview lasts while the draft is still the previewed look; a change from another tab ends it.
  const preview = started && same(stored, started.look) ? started : null;
  const previewing = useRef(false);
  // Set aside by a preview this tab is not showing: one in another tab, or one a closed tab left open.
  const asideRaw = useSyncExternalStore(subscribeAside, () => rawAside(world), () => "");
  const strayAside = !preview && asideRaw ? ownLook(published, setAside(world)?.stored) : null;

  useEffect(() => {
    previewing.current = Boolean(preview);
  }, [preview]);

  useEffect(() => {
    const leave = () => {
      if (!previewing.current) return;
      previewing.current = false;
      putBack(world);
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [world]);

  function show(candidate: Look) {
    const own = putAside(world, stored ?? null);
    if (!own) return;
    setStarted({ look: candidate, own: ownLook(published, own.stored) });
    setCopied(false);
    saveDraft(world, candidate);
  }

  function back() {
    setStarted(null);
    putBack(world);
  }

  /** Keeps the draft as it is now. Editing does the same, so a previewed look becomes the draft. */
  function keep() {
    dropAside(world);
    setStarted(null);
  }

  function edit(change: (l: Look) => Look) {
    keep();
    setCopied(false);
    saveDraft(world, change(structuredClone(look)));
  }

  function discard() {
    keep();
    clearDraft(world);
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
          {preview ? (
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

        {strayAside ? (
          <div className={styles.chosen} role="status">
            <p>
              <strong>A drafted look was left on preview,</strong> here or in another tab, so the draft is now “{look.name}”.
              Your own {strayAside.isDraft ? `draft “${strayAside.look.name}”` : `look is the published “${strayAside.look.name}”`}.
            </p>
            <div className={styles.actions}>
              <button type="button" className="button" onClick={back}>
                {strayAside.isDraft ? "Put back your draft" : "Go back to the published look"}
              </button>
              <button type="button" className="textlink" onClick={keep}>
                Keep “{look.name}”
              </button>
            </div>
          </div>
        ) : null}

        <Candidates
          world={world}
          current={preview?.own.look ?? look}
          ownIsDraft={preview?.own.isDraft ?? isDraft}
          drafts={drafts}
          previewing={preview?.look ?? null}
          canDraft={canDraft}
          onPreview={show}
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
            <summary>The prompt for each place ({plateContext.subjects.length})</summary>
            <p className={styles.note}>
              {plateContext.sample
                ? "Sample places: this world has no built places yet, so these are written examples, not what would be sent."
                : "The world’s most-mentioned places, built exactly as a picture of each would be asked for."}
            </p>
            <ul>
              {plateContext.subjects.map((p) => (
                <li key={p.name}>
                  <span className={styles.label}>{p.name}</span>
                  <p>{plateInstruction(look, p, plateContext.rating, plateContext.era)}</p>
                </li>
              ))}
            </ul>
          </details>
        </Section>

        <div className={styles.actions}>
          <button type="button" className="button" onClick={copy} disabled={problems.length > 0}>
            Copy the look record
          </button>
          {isDraft && !preview ? (
            <button type="button" className="textlink" onClick={discard}>
              Discard the draft
            </button>
          ) : null}
          <p className={styles.note} role="status">
            {copied
              ? "Copied. A world’s Profile page logs only the published and drafted looks; an edited look is published by hand."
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
