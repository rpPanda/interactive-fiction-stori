"use client";
// The kit editor: one panel for each group of the kit's vocabulary, the house kits and the three drafted kits to take whole or mix from, the
// author's description of the feel they want, and a live preview of the reading page. What is saved is the whole kit (or,
// when only locks changed, the locks), through the world's log, so Undo is the same as for any edit. Nothing here can
// make a kit the checks refuse: the vocabulary is closed, and checkKit runs on every change and again when saving.

import Link from "next/link";
import { useActionState, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { edit } from "@/app/worlds/actions";
import { checkKitForSave, VARIABLES, type Kit, type Lock } from "@/lib/kit";
import { GROUP_LABELS } from "@/lib/kit-vocab";
import { contrast, CONTRAST_PAIRS, fontByFamily, FONTS, MIN_CONTRAST, type Look } from "@/lib/look";
import { plateInstruction, type Era, type PlateSubject } from "@/lib/plate-prompt";
import { DIALS, DIAL_KEYS, dialWords, VIBE_ERA_MAX, VIBE_TEXT_MAX, type VibeBrief } from "@/lib/vibe";
import type { DraftKit } from "@/src/looks/author";
import type { DraftOffer } from "@/src/looks/draft";
import { sameKit, setAt, takeGroup } from "@/src/looks/kit-edit";
import { GROUP_ORDER, variablesOf, type GroupKey } from "@/src/looks/variables";
import { bindingOf, clothOf, INVITATION_MAX, MOTIF_LABEL, MOTIFS } from "@/lib/cloth";
import type { Rating } from "@/src/world/operations";
import { draftKitsAction, redrawPicturesAction, saveKitAction } from "./actions";
import { Section, Select } from "./controls";
import { VariableRow } from "./VariableRow";
import styles from "./looks.module.css";

const COLOR_LABELS: Record<keyof Look["colors"], { label: string; detail: string }> = {
  ground: { label: "Page", detail: "The ground the story is printed on" },
  leaf: { label: "Journal", detail: "The journal’s leaf, and a choice under the pointer" },
  ink: { label: "Ink", detail: "Text, headings and strong rules" },
  ink2: { label: "Secondary ink", detail: "Captions and notes" },
  hair: { label: "Hairlines", detail: "Rules between choices and sections" },
};

const CATEGORY_ORDER = ["serif", "old-style", "didone", "slab", "sans", "inscriptional", "condensed", "deco", "western", "blackletter", "uncial"];

function fontOptions(role: "heading" | "body") {
  const groups = new Map<string, string[]>();
  for (const f of FONTS.filter((x) => x.roles.includes(role))) groups.set(f.category, [...(groups.get(f.category) ?? []), f.family]);
  return [...groups.entries()].sort((a, b) => CATEGORY_ORDER.indexOf(a[0]) - CATEGORY_ORDER.indexOf(b[0]));
}

/** What a new night variant starts from: a dark page that passes the same floor, for the author to tune. */
const NIGHT_START: NonNullable<Kit["night"]> = {
  colors: { ground: "#15171a", leaf: "#1e2125", ink: "#e8e4da", ink2: "#b3ada0", hair: "#3a3d42" },
  blend: "normal",
};

const GROUP_OF = new Map(VARIABLES.map((v) => [v.path, v.group]));

/** The panel a failing field belongs to, so a problem can lead to it. */
function groupOfField(field: string): GroupKey | null {
  const path = field.startsWith("locks.") ? field.slice("locks.".length).replace(/\.open(\.\d+)?$/, "") : field;
  const known = GROUP_OF.get(path);
  if (known) return known;
  if (path.startsWith("colors") || path.startsWith("night")) return "paper";
  if (path.startsWith("heading") || path.startsWith("body")) return "type";
  if (path.startsWith("plate") || path.startsWith("pictures")) return "pictures";
  const root = path.split(".")[0];
  return root in GROUP_LABELS ? (root as GroupKey) : null;
}

const LETTERS = ["A", "B", "C", "D"];

type Props = {
  worldId: string;
  /** The route's own id for the world, which the preview frame loads. */
  routeId: string;
  worldName: string;
  /** The kit the world's log records now, or the one the editor starts from when it holds none. */
  saved: Kit;
  source: string | null;
  brief: VibeBrief | null;
  drafts: DraftKit[];
  draftingOffer: DraftOffer;
  draftLimits: { budgetUsd: number; authorDailyRuns: number; worldDailyRuns: number };
  keyBudget: { capUsd: number; remainingUsd: number } | null;
  /** Editing is on and this reader may edit the world. */
  canEdit: boolean;
  plate: { rating: Rating; era: Era; subjects: PlateSubject[]; sample: boolean };
  previewNote: string;
};

export function KitEditor({ worldId, routeId, worldName, saved, source: savedSource, brief, drafts, draftingOffer, draftLimits, keyBudget, canEdit, plate, previewNote }: Props) {
  const [kit, setKit] = useState<Kit>(saved);
  const [source, setSource] = useState(savedSource ?? "by hand");
  // The saved kit changed (a save, or an undo): the editor starts again from it. A change in the draft is not a change in the saved kit.
  const savedKey = JSON.stringify(saved);
  const [seen, setSeen] = useState(savedKey);
  if (seen !== savedKey) {
    setSeen(savedKey);
    setKit(saved);
    setSource(savedSource ?? "by hand");
  }

  const [previewing, setPreviewing] = useState<DraftKit | null>(null);
  const [night, setNight] = useState(false);
  const [device, setDevice] = useState<"laptop" | "phone">("laptop");
  const [view, setView] = useState<"chapter" | "bound">("chapter");

  const [saveState, save, saving] = useActionState(saveKitAction, null);
  const [draftState, draft, drafting] = useActionState(draftKitsAction, null);
  const [redrawState, redraw, redrawing] = useActionState(redrawPicturesAction, null);
  const [undoState, undo, undoing] = useActionState(edit, null);

  const dirty = !sameKit(kit, saved);
  const checked = useMemo(() => checkKitForSave(kit), [kit]);
  const problems = checked.problems;
  const lettered = useMemo(() => drafts.filter((d) => d.from === "draft").map((d, i) => ({ ...d, letter: LETTERS[i] ?? "?" })), [drafts]);
  const choices = useMemo(() => lettered.map((d) => ({ letter: d.letter, kit: d.kit })), [lettered]);
  const houses = useMemo(() => drafts.filter((d) => d.from === "house"), [drafts]);

  function change(next: Kit, from?: string) {
    setKit(next);
    setSource((s) => from ?? (s === "published" ? "by hand" : s));
  }

  const cloth = clothOf(kit, worldId);
  const setValue = (path: string, value: unknown) => change(setAt(kit, path, value));
  const setLock = (path: string, lock: Lock) => {
    const locks = { ...kit.locks };
    if (lock === "fixed") delete locks[path];
    else locks[path] = lock;
    change({ ...kit, locks });
  };

  // The preview shows what the author is on (or a draft they are looking at) as the reading page, kept to what passes the floor.
  const frame = useRef<HTMLIFrameElement>(null);
  const shown = previewing?.kit ?? kit;
  const readable = previewing ? true : problems.length === 0;
  const post = useCallback(() => {
    if (readable) frame.current?.contentWindow?.postMessage({ type: "kit", kit: shown, night }, window.location.origin);
  }, [shown, night, readable]);
  useEffect(() => post(), [post]);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.source === frame.current?.contentWindow && (e.data as { type?: unknown } | null)?.type === "ready") post();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [post]);

  const reasonsOf = (group: GroupKey) => lettered.flatMap((d) => (d.reasons[group] ? [{ letter: d.letter, name: d.name, reason: d.reasons[group] }] : []));

  const chosen = (d: DraftKit) => (
    <div className={styles.chosen} role="status">
      <p>
        <strong>{d.name}.</strong> {d.rationale}
      </p>
      <div className={styles.actions}>
        <button
          type="button"
          className="button"
          onClick={() => {
            change(structuredClone(d.kit), d.from === "house" ? `house: ${d.name}` : `draft: ${d.name}`);
            setPreviewing(null);
          }}
        >
          Use this kit whole
        </button>
        <button type="button" className="textlink" onClick={() => setPreviewing(null)}>
          Back to your kit
        </button>
      </div>
      <p className={styles.note}>Using it whole replaces every variable and lock. To keep your own, take single groups from it in the panels below instead.</p>
    </div>
  );

  function dayInks(prefix: "colors" | "night.colors") {
    const colors = (prefix === "colors" ? kit.colors : kit.night?.colors) as Look["colors"];
    return (
      <>
        <ul className={styles.colors}>
          {(Object.keys(COLOR_LABELS) as (keyof Look["colors"])[]).map((key) => (
            <li key={key}>
              <label className={styles.colorRow}>
                <input type="color" className={styles.swatch} value={colors[key]} onChange={(e) => setValue(`${prefix}.${key}`, e.target.value)} />
                <span>
                  <span className={styles.label}>{COLOR_LABELS[key].label}</span>
                  <span className={styles.detail}>
                    {COLOR_LABELS[key].detail} · {colors[key]}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <table className={styles.contrast}>
          <caption className="visually-hidden">{prefix === "colors" ? "Contrast of each ink on its ground by day" : "Contrast of each ink on its ground at night"}</caption>
          <tbody>
            {CONTRAST_PAIRS.map((p) => {
              const ratio = contrast(colors[p.fg], colors[p.bg]);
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
      </>
    );
  }

  function extras(group: GroupKey) {
    if (group === "paper") {
      return (
        <>
          <h3 className={styles.subHeading}>Inks by day</h3>
          {dayInks("colors")}
          <h3 className={styles.subHeading}>Inks at night</h3>
          {kit.night ? (
            <>
              {dayInks("night.colors")}
              <fieldset className={styles.choiceGroup}>
                <legend className={styles.label}>How a picture meets a dark page</legend>
                <div className={styles.choiceRow}>
                  {(["normal", "multiply"] as const).map((b) => (
                    <label key={b} className={styles.option}>
                      <input type="radio" name="night-blend" className={styles.radio} checked={kit.night?.blend === b} onChange={() => setValue("night.blend", b)} />
                      {b === "normal" ? "As drawn" : "Printed into the page"}
                    </label>
                  ))}
                </div>
              </fieldset>
              <button type="button" className="textlink" onClick={() => change({ ...kit, night: undefined })}>
                Take the night variant away
              </button>
            </>
          ) : (
            <>
              <p className={styles.detail}>This kit has no night variant, so readers who read at night get the day page. Add one to set its inks.</p>
              <button type="button" className="textlink" onClick={() => change({ ...kit, night: structuredClone(NIGHT_START) })}>
                Add a night variant
              </button>
            </>
          )}
        </>
      );
    }
    if (group === "type") {
      const head = fontByFamily(kit.heading.family);
      const weights = (head?.faces ?? []).filter((f) => !f.italic).map((f) => f.weight);
      return (
        <>
          <Select
            label="Heading face"
            value={kit.heading.family}
            groups={fontOptions("heading")}
            onChange={(family) => {
              const have = (fontByFamily(family)?.faces ?? []).filter((f) => !f.italic).map((f) => f.weight);
              change({ ...kit, heading: { ...kit.heading, family, weight: have.includes(kit.heading.weight) ? kit.heading.weight : (have.at(-1) ?? 400) } });
            }}
          />
          <label className={styles.field}>
            <span className={styles.label}>Heading weight</span>
            <select className={styles.blank} value={kit.heading.weight} onChange={(e) => setValue("heading.weight", Number(e.target.value))}>
              {weights.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </label>
          <Select label="Body face" value={kit.body.family} groups={fontOptions("body")} onChange={(family) => setValue("body.family", family)} />
        </>
      );
    }
    if (group === "pictures") {
      return (
        <>
          <label className={styles.field}>
            <span className={styles.label}>Art direction</span>
            <span className={styles.detail}>Every picture’s prompt starts with this. Name a medium and its inks; never a living illustrator.</span>
            <textarea className={styles.area} rows={7} maxLength={900} value={kit.plate.direction} onChange={(e) => setValue("plate.direction", e.target.value)} />
          </label>
          <p className={styles.note}>
            Pictures are drawn in the image style <strong>{kit.pictures.style}</strong>, which the house sets, not the kit.
          </p>
          <details className={styles.prompts}>
            <summary>The prompt for each place ({plate.subjects.length})</summary>
            <p className={styles.note}>
              {plate.sample
                ? "Sample places: this world has no built places yet, so these are written examples, not what would be sent."
                : "The world’s most-mentioned places, built exactly as a picture of each would be asked for."}
            </p>
            <ul>
              {plate.subjects.map((p) => (
                <li key={p.name}>
                  <span className={styles.label}>{p.name}</span>
                  <p>{plateInstruction(kit, p, plate.rating, plate.era)}</p>
                </li>
              ))}
            </ul>
          </details>
        </>
      );
    }
    return null;
  }

  return (
    <main id="main" className={styles.layout}>
      <div className={styles.controls}>
        <h1 className={styles.heading}>The kit of {worldName}</h1>
        <p className={styles.lede}>
          How this world’s pages are printed and how they move: paper, type, chapter openings, marks, documents, motion, pictures and the page’s own words. Readers cannot change it; for each
          variable you choose whether it is fixed, or open to the director within a range.
        </p>
        <p className={styles.status}>
          {saveState?.ok && !dirty ? (
            <strong>Saved.</strong>
          ) : dirty ? (
            <>
              <strong>Unsaved changes</strong> to “{saved.name}”.
            </>
          ) : (
            <>
              <strong>“{saved.name}”</strong>
              {savedSource ? `, from ${savedSource}.` : ". Nothing is saved for this world yet, so this is plain paper to start from."}
            </>
          )}
        </p>
        {!canEdit ? <p className={styles.note}>Editing is switched off here, so the kit can be looked at and tried but not saved.</p> : null}

        <fieldset className={styles.bare} disabled={!canEdit}>
          {houses.length ? (
            <Section id="house" title="Start from a house kit">
              <p className={styles.detail}>Five kits the house has checked against the reading floor. Pick one to see it on the page, then use it whole. Nothing is saved until you save the kit.</p>
              <ul className={styles.houseStrip}>
                {houses.map((d) => (
                  <li key={d.name}>
                    <button type="button" className={styles.tile} aria-pressed={previewing?.from === "house" && previewing.name === d.name} onClick={() => setPreviewing(d)}>
                      <Specimen look={d.kit} />
                      <span className={styles.tileName}>{d.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {previewing?.from === "house" ? chosen(previewing) : null}
            </Section>
          ) : null}
          <Section id="feel" title="The feel you want">
            {draftingOffer.available ? (
              <>
                <p className={styles.note}>
                  {`Expected cost: ${draftingOffer.expectedCost} for ${draftingOffer.model}; never more than $${draftLimits.budgetUsd.toFixed(2)} per run. Up to ${draftLimits.authorDailyRuns} runs per author and ${draftLimits.worldDailyRuns} per world each UTC day.`}
                  {keyBudget ? ` Your key’s monthly limit is $${keyBudget.capUsd.toFixed(2)}; $${keyBudget.remainingUsd.toFixed(2)} remains.` : ""}
                </p>
                <form action={draft} className={styles.draftForm}>
                  <input type="hidden" name="worldId" value={worldId} />
                  <label className={styles.field}>
                    <span className={styles.label}>In your own words</span>
                    <span className={styles.detail}>Such as “rain on gaslit cobbles, the hush of a consulting room”.</span>
                    <textarea name="text" className={styles.area} rows={3} maxLength={VIBE_TEXT_MAX} defaultValue={brief?.text ?? ""} disabled={drafting} />
                  </label>
                  <label className={styles.field}>
                    <span className={styles.label}>Era or place, if you want to say it</span>
                    <input name="era" className={styles.blank} maxLength={VIBE_ERA_MAX} defaultValue={brief?.era ?? ""} disabled={drafting} placeholder="Taken from the world’s period when left empty" />
                  </label>
                  <div className={styles.dials}>
                    {DIAL_KEYS.map((d) => (
                      <label key={d} className={styles.field}>
                        <span className={styles.label}>{DIALS[d].label}</span>
                        <select name={d} className={styles.blank} defaultValue={brief?.dials[d] === undefined ? "" : String(brief.dials[d])} disabled={drafting}>
                          <option value="">No preference</option>
                          {[-2, -1, 0, 1, 2].map((n) => (
                            <option key={n} value={n}>
                              {dialWords(d, n)}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                  <div className={styles.actions}>
                    <button type="submit" className="button" disabled={drafting}>
                      {lettered.length ? "Draft three new kits" : "Draft three kits"}
                    </button>
                    <p className={styles.note} role="status">
                      {drafting ? "Drafting. This takes under a minute; the kits below are replaced when it is done." : draftState?.ok ? draftState.message : (draftState?.error ?? null)}
                    </p>
                  </div>
                </form>
              </>
            ) : (
              <p className={styles.note} role="status">{draftingOffer.message}</p>
            )}
          </Section>

          <Section id="drafts" title="Drafted kits">
            {lettered.length ? (
              <>
                <p className={styles.detail}>
                  Each passes the reading checks. Look at one on the page, take it whole, or take single variables or whole groups from several: every panel below offers them.
                </p>
                <ul className={styles.strip}>
                  <li>
                    <button type="button" className={styles.tile} aria-pressed={previewing === null} onClick={() => setPreviewing(null)}>
                      <Specimen look={kit} />
                      <span className={styles.tileName}>Your kit</span>
                    </button>
                  </li>
                  {lettered.map((d) => (
                    <li key={d.letter}>
                      <button type="button" className={styles.tile} aria-pressed={previewing?.from === "draft" && previewing.name === d.name} onClick={() => setPreviewing(d)}>
                        <Specimen look={d.kit} />
                        <span className={styles.tileName}>
                          {d.letter}: {d.name}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {previewing && previewing.from !== "house" ? chosen(previewing) : null}
              </>
            ) : (
              <p className={styles.detail}>None yet. A model can draft three whole kits from the world’s profile and voice, and from what you describe above.</p>
            )}
          </Section>

          <div className={styles.checks} role="status" aria-live="polite">
            {problems.length ? (
              <>
                <p className={styles.checksHeading}>Not readable enough to save yet</p>
                <ul>
                  {problems.map((p) => {
                    const group = groupOfField(p.field);
                    return (
                      <li key={p.field + p.message}>
                        {group ? (
                          <a href={`#group-${group}`} className="textlink">
                            {p.field}
                          </a>
                        ) : (
                          p.field
                        )}
                        : {p.message}
                      </li>
                    );
                  })}
                </ul>
                <p className={styles.note}>The preview keeps the last kit that passed until these pass.</p>
              </>
            ) : (
              <p className={styles.checksHeading}>Passes the reading checks</p>
            )}
          </div>

          <Section id="name" title="Name">
            <label className={styles.field}>
              <span className="visually-hidden">Name of the kit</span>
              <input className={styles.blank} value={kit.name} maxLength={40} onChange={(e) => setValue("name", e.target.value)} />
            </label>
          </Section>

          <Section id="covers" title="Covers and spines">
            <p className={styles.detail}>Every book from this world is bound in this colour and motif, each in its own version of them. Books already opened keep the binding they were opened in.</p>
            <ul className={styles.spines} aria-hidden="true">
              {["one", "two", "three", "four", "five", "six", "seven", "eight"].map((n) => {
                const b = bindingOf(n, cloth);
                return b ? <li key={n} style={{ background: `${b.band} ${b.image} center / ${b.repeat}px` }} /> : null;
              })}
            </ul>
            <label className={styles.colorRow}>
              <input type="color" className={styles.swatch} value={cloth.color} onChange={(e) => change({ ...kit, cover: { ...(kit.cover ?? { motif: cloth.motif }), color: e.target.value } })} />
              <span>
                <span className={styles.label}>Cloth</span>
                <span className={styles.detail}>The colour the books’ own colours are taken from · {cloth.color}</span>
              </span>
            </label>
            <fieldset className={styles.choiceGroup}>
              <legend className={styles.label}>Motif</legend>
              <div className={styles.choiceRow}>
                {[...(cloth.stamps ? (["stamped"] as const) : []), ...MOTIFS].map((m) => (
                  <label key={m} className={styles.option}>
                    <input type="radio" name="cover-motif" className={styles.radio} checked={cloth.motif === m} onChange={() => change({ ...kit, cover: { ...(kit.cover ?? { color: cloth.color }), motif: m } })} />
                    {m === "stamped" ? `Drawn for this world: ${cloth.stamps?.emblem.of}` : MOTIF_LABEL[m]}
                  </label>
                ))}
              </div>
            </fieldset>
            {kit.cover?.foil ? (
              <label className={styles.colorRow}>
                <input type="color" className={styles.swatch} value={kit.cover.foil} onChange={(e) => change({ ...kit, cover: { ...kit.cover!, foil: e.target.value } })} />
                <span>
                  <span className={styles.label}>Foil</span>
                  <span className={styles.detail}>The colour the pattern is stamped in · {kit.cover.foil}</span>
                </span>
              </label>
            ) : null}
            {kit.cover?.invitation ? (
              <label className={styles.field}>
                <span className={styles.label}>The line at the door</span>
                <input className={styles.blank} value={kit.cover.invitation} maxLength={INVITATION_MAX} onChange={(e) => change({ ...kit, cover: { ...kit.cover!, invitation: e.target.value } })} />
              </label>
            ) : null}
            {kit.cover ? (
              <button type="button" className="textlink" onClick={() => change({ ...kit, cover: undefined })}>
                Take them from the look instead
              </button>
            ) : (
              <p className={styles.detail}>Taken from this world’s look until you choose.</p>
            )}
          </Section>

          {GROUP_ORDER.map((group) => (
            <Section key={group} id={`group-${group}`} title={GROUP_LABELS[group]}>
              {reasonsOf(group).length ? (
                <details className={styles.prompts}>
                  <summary>What the drafts did here</summary>
                  <ul>
                    {reasonsOf(group).map((r) => (
                      <li key={r.letter}>
                        <span className={styles.label}>
                          {r.letter}: {r.name}
                        </span>
                        <p>{r.reason}</p>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              {lettered.length ? (
                <div className={styles.chips} role="group" aria-label={`Take the whole ${GROUP_LABELS[group].toLowerCase()} group from a draft`}>
                  <span className={styles.detail}>Take this whole group from</span>
                  {lettered.map((d) => (
                    <button key={d.letter} type="button" className={styles.chip} onClick={() => change(takeGroup(kit, d.kit, group), "mixed")}>
                      {d.letter}: {d.name}
                    </button>
                  ))}
                </div>
              ) : null}
              {extras(group)}
              {variablesOf(group).map((v) => (
                <VariableRow key={v.path} variable={v} kit={kit} drafts={choices} onValue={setValue} onLock={setLock} />
              ))}
            </Section>
          ))}

          <form action={save} className={styles.saveBar}>
            <input type="hidden" name="worldId" value={worldId} />
            <input type="hidden" name="source" value={source} />
            <input type="hidden" name="kit" value={JSON.stringify(kit)} />
            <div className={styles.actions}>
              <button type="submit" className="button" disabled={saving || !dirty}>
                Save the kit
              </button>
              {dirty ? (
                <button type="button" className="textlink" onClick={() => change(saved, savedSource ?? "by hand")}>
                  Discard the changes
                </button>
              ) : null}
              <p className={styles.note} role="status">
                {saving ? "Saving." : saveState && !saveState.ok ? saveState.error : null}
              </p>
            </div>
          </form>
        </fieldset>

        {saveState?.ok && !dirty ? (
          <div className={styles.chosen} role="status">
            <form action={undo} className={styles.actions}>
              <input type="hidden" name="worldId" value={worldId} />
              <input type="hidden" name="intent" value="undo" />
              <input type="hidden" name="seq" value={saveState.undoSeq} />
              <p>{saveState.message}.</p>
              <button type="submit" className="textlink" disabled={undoing}>
                Undo
              </button>
            </form>
            {undoState && undoState.ok === false ? <p className={styles.note}>Not undone. {undoState.error}</p> : null}
            {saveState.art ? (
              <div>
                <p>
                  The art direction changed. Pictures already drawn keep the old direction until they are drawn again; nothing is redrawn unless you ask.
                </p>
                <form action={redraw} className={styles.actions}>
                  <input type="hidden" name="worldId" value={worldId} />
                  {redrawState?.ok && redrawState.confirm ? <input type="hidden" name="confirm" value="yes" /> : null}
                  <button type="submit" className="button" disabled={redrawing}>
                    {redrawState?.ok && redrawState.confirm ? `Redraw ${redrawState.wouldDraw} ${redrawState.wouldDraw === 1 ? "picture" : "pictures"}` : "Redraw the pictures"}
                  </button>
                  <p className={styles.note} role="status">
                    {redrawing ? "Drawing." : redrawState?.ok ? redrawState.message : (redrawState?.error ?? "Counts first, and spends nothing until you confirm.")}
                  </p>
                </form>
              </div>
            ) : null}
          </div>
        ) : null}

        <p className={styles.note}>
          <Link href={`/worlds/${worldId}/ready`}>Back to the world’s Ready page</Link>
        </p>
      </div>

      <div className={styles.preview}>
        <div className={styles.previewBar}>
          <span className={styles.label}>Preview</span>
          <div className={styles.segmented} role="group" aria-label="Day or night">
            {(["day", "night"] as const).map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={night === (n === "night")}
                onClick={() => setNight(n === "night")}
                title={n === "night" && !shown.night ? "This kit has no night variant, so the page draws one from the day inks" : undefined}
              >
                {n === "day" ? "Day" : "Night"}
              </button>
            ))}
          </div>
          <div className={styles.segmented} role="group" aria-label="Preview size">
            {(["laptop", "phone"] as const).map((d) => (
              <button key={d} type="button" aria-pressed={device === d} onClick={() => setDevice(d)}>
                {d === "laptop" ? "Laptop" : "Phone"}
              </button>
            ))}
          </div>
          <div className={styles.segmented} role="group" aria-label="Part of the book">
            {(["chapter", "bound"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
                {v === "chapter" ? "A chapter" : "Bound page"}
              </button>
            ))}
          </div>
        </div>
        <iframe
          ref={frame}
          className={styles.frame}
          data-device={device}
          title={`Preview of the ${worldName} reading page`}
          src={`/looks/${routeId}/preview?preview=draft${view === "bound" ? "&state=hopeful" : ""}`}
        />
        <p className={styles.note}>{previewNote}</p>
      </div>
    </main>
  );
}

/** A small proof of a kit: its paper, ink, heading face and body face, with the journal's leaf below. */
function Specimen({ look }: { look: Look }) {
  const face = (family: string) => `"${family}", ${fontByFamily(family)?.category === "sans" ? "sans-serif" : "serif"}`;
  const style = {
    "--s-ground": look.colors.ground,
    "--s-leaf": look.colors.leaf,
    "--s-ink": look.colors.ink,
    "--s-ink2": look.colors.ink2,
    "--s-hair": look.colors.hair,
  } as CSSProperties;
  return (
    <span className={styles.specimen} style={style} aria-hidden="true">
      <span className={styles.specimenHead} style={{ fontFamily: face(look.heading.family), fontWeight: look.heading.weight, letterSpacing: `${look.heading.tracking}em` }}>
        Aa
      </span>
      <span className={styles.specimenBody} style={{ fontFamily: face(look.body.family) }}>
        Chapter one
      </span>
      <span className={styles.specimenLeaf} />
    </span>
  );
}
