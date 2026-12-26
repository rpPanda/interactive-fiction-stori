"use client";

// A candidate's reading experience: the world's design, or a look for this story alone, chosen as printed samples and
// fine-tuned within the kit's own closed vocabulary. The form holds only its draft; the server gives it the world, the
// recipes and their custom experiences, and the parent saves. Props that cross from a server component must be
// serializable, so the callbacks come from a client parent.

import "@/lib/font-faces.css";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Genre } from "@/lib/catalogue";
import { directorMay, type Kit } from "@/lib/kit";
import {
  ARRIVALS,
  CHAPTER_NUMBERS,
  FIGURES,
  FIRST_LINES,
  HEADING_ALIGNS,
  HEADING_CASES,
  JUSTIFICATIONS,
  PARAGRAPHS,
  PICTURE_FREQUENCIES,
  REVEALS,
  SCENE_BREAKS,
  TEMPOS,
  TEXTURES,
} from "@/lib/kit-vocab";
import { kitData } from "@/lib/kit-style";
import { CLOSES, lookStyle } from "@/lib/look";
import {
  READING_EXPERIENCE_VERSION,
  resolveReadingExperience,
  validateReadingExperience,
  type InteriorMode,
  type Interlude,
  type ReadingEffect,
  type ReadingExperienceIssue,
  type ReadingExperienceV1,
  type ReadingRecipeDefinition,
  type RecipeId,
} from "@/lib/reading-experience";
import { markOrnament, ORNAMENTS } from "@/app/t/[slug]/read/kit-marks";
import { getAt, sameKit, setAt } from "@/src/looks/kit-edit";
import { valueLabel, VARIABLE_INFO } from "@/src/looks/variables";
import styles from "./reading-experience-form.module.css";

export type ReadingExperienceRecipe = ReadingRecipeDefinition & { baseKit: Kit };

export type WorldKitDraft = { name: string; kit: Kit; rationale: string };

/** One of the five original house kits, set into this world by composeCustomKit. */
export type ReadingBase = { name: string; kit: Kit };

export type ReadingExperienceDraftStatus = { dirty: boolean; valid: boolean; errors: ReadingExperienceIssue[] };

export type ReadingExperienceFormProps = {
  storyTitle: string;
  genre: Genre;
  plannedChapters: number;
  selectedIllustrationChapters: number[];
  worldKit: Kit;
  recipes: ReadingExperienceRecipe[];
  /** Each recipe built on this world's kit by the server (buildCustomExperience). */
  customExperiences: Partial<Record<RecipeId, ReadingExperienceV1>>;
  /** The five original house kits, each set into this world by the server (composeCustomKit), for the Fine-tune base. */
  bases: ReadingBase[];
  /** The world's kit drafts: suggestions to use for this story, never changed by it. */
  worldDrafts: WorldKitDraft[];
  saved: { experience: ReadingExperienceV1 | null; revision: number; damaged?: boolean; unavailable?: boolean };
  published: boolean;
  readOnlyReason: string | null;
  pending: boolean;
  error: string | null;
  /** Validation issues returned by the save action, kept beside the corresponding controls. */
  serverErrors?: ReadingExperienceIssue[];
  /** The save was refused because the story changed since it was loaded. */
  stale?: boolean;
  /** Called after the draft has been taken from the saved experience again; the parent may load a newer one. */
  onReload?: () => void;
  /** The last valid experience, or null until one exists, and how the draft stands against the saved one. */
  onDraftChange: (experience: ReadingExperienceV1 | null, status: ReadingExperienceDraftStatus) => void;
  /** Clears an earlier action result when the author changes a control. */
  onDraftEdit?: () => void;
  onSave: (experience: ReadingExperienceV1, expectedRevision: number) => void;
};

type FormContext = Pick<
  ReadingExperienceFormProps,
  | "genre"
  | "plannedChapters"
  | "selectedIllustrationChapters"
  | "worldKit"
  | "recipes"
  | "customExperiences"
  | "bases"
  | "worldDrafts"
  | "saved"
  | "published"
  | "readOnlyReason"
>;

type Setting = Pick<ReadingExperienceV1, "interlude" | "effect" | "interior" | "allowPronouns">;

type Draft = Setting & {
  source: "world" | "custom";
  recipe: RecipeId | null;
  kit: Kit;
  chapters: number[];
};

type Target = { kind: "world" } | { kind: "recipe"; id: RecipeId } | { kind: "base"; index: number } | { kind: "draft"; index: number };

type FormState = {
  draft: Draft;
  /** The look and settings as the author last chose them; a switch is weighed against what has changed since. */
  chosen: Draft;
  touched: boolean;
  /** The saved experience and published state this draft was started from. */
  startedFrom: string;
  /** Publication deliberately starts a fresh draft. */
  startedPolicy: string;
  confirm: Target | null;
  errors: ReadingExperienceIssue[];
  lastValid: ReadingExperienceV1 | null;
};

type FormAction =
  | { type: "choose"; target: Target }
  | { type: "answer"; replace: boolean }
  | { type: "change"; patch: Partial<Setting> }
  | { type: "toggle-chapter"; chapter: number; checked: boolean }
  | { type: "design"; path: string; value: unknown }
  | { type: "reset" } // a deliberate reload: take the saved experience again
  | { type: "sync" }; // adopt a changed saved version unless a touched draft would be lost

type Option<T extends string> = { value: T; label: string; hint?: string };

const WORLD_SENTENCE = "The world’s own paper, type and marks, as its other stories are set.";
const BASE_SENTENCE = "A house kit, set into this world’s name, plate and pictures.";

const SAMPLE_TEXT = [
  "The lamp was lit before the rain began, and nobody in the house spoke of the letter on the hall table.",
  "By morning the letter had gone, and so had the blue ribbon that had been tied round it.",
  "Nobody asked where it went. The rain kept on until the lamp burned low.",
];

const NO_ISSUES: ReadingExperienceIssue[] = [];

const INTERLUDES: Option<Interlude>[] = [
  { value: "quiet", label: "Quiet", hint: "A rule or an ornament and one sentence." },
  { value: "memory", label: "Memory", hint: "A picture or a passage from the same scene, when the reader asks for it." },
  { value: "casebook", label: "Casebook", hint: "Up to three people already met, with their entries." },
  { value: "letters", label: "Letters", hint: "An already-read letter, unfolded on request." },
  { value: "journey", label: "Journey", hint: "The places visited so far, in reading order." },
  { value: "collection", label: "Collection", hint: "The latest chapter headings and their lines." },
];

const EFFECTS: Option<ReadingEffect>[] = [
  { value: "still", label: "Still", hint: "The picture stays still while the reader waits." },
  { value: "lantern", label: "Lantern", hint: "A light moves over the picture while the reader waits." },
  { value: "candles", label: "Candles", hint: "Candlelight glows over the picture while the reader waits." },
  { value: "fog", label: "Fog", hint: "A fog the reader wipes away while the reader waits." },
];

const INTERIORS: Option<InteriorMode>[] = [
  { value: "off", label: "Off", hint: "No pictures inside the book; the text stands alone." },
  { value: "existing", label: "As the design sets them", hint: "The pictures the world’s design already sets, within the spending caps." },
];
const SELECTED_INTERIOR: Option<InteriorMode> = {
  value: "selected",
  label: "Selected chapters",
  hint: "An illustration may follow a chapter the reader has finished and chosen to continue from.",
};

/** The kit's closed lists the fine-tuning offers, by path; each label and hint comes from the variable's own entry. */
const KIT_CHOICES: Record<string, readonly string[]> = {
  "paper.texture": TEXTURES,
  "type.paragraph": PARAGRAPHS,
  "type.firstLine": FIRST_LINES,
  "type.justify": JUSTIFICATIONS,
  "type.headingCase": HEADING_CASES,
  "type.headingAlign": HEADING_ALIGNS,
  "type.figures": FIGURES,
  "openings.number": CHAPTER_NUMBERS,
  "marks.close": CLOSES,
  "breaks.scene": SCENE_BREAKS,
  "motion.arrival": ARRIVALS,
  "motion.reveal": REVEALS,
  "motion.tempo": TEMPOS,
  "pictures.frequency": PICTURE_FREQUENCIES,
};

const idOf = (path: string) => `rx-${path.replace(/\./g, "-")}`;

const labelOf = <T extends string>(options: Option<T>[], value: T) => options.find((o) => o.value === value)?.label ?? value;

const draftOf = (experience: ReadingExperienceV1): Draft => ({
  source: experience.source,
  recipe: experience.recipe,
  kit: structuredClone(experience.kit),
  interlude: experience.interlude,
  effect: experience.effect,
  interior: experience.interior,
  chapters: [...experience.chapters],
  allowPronouns: experience.allowPronouns,
});

const toExperience = (draft: Draft): ReadingExperienceV1 => ({
  version: READING_EXPERIENCE_VERSION,
  source: draft.source,
  recipe: draft.recipe,
  kit: draft.kit,
  interlude: draft.interlude,
  effect: draft.effect,
  interior: draft.interior,
  chapters: draft.interior === "selected" ? draft.chapters : [],
  allowPronouns: draft.allowPronouns,
});

const interiorSummary = (draft: Draft) => {
  if (draft.interior !== "selected") return labelOf(INTERIORS, draft.interior);
  return draft.chapters.length ? `Illustrations after chapters ${draft.chapters.join(", ")}` : "Illustrations after selected chapters";
};

/** The world's own experience when no story has saved one: the same default the reader gets. */
const worldDefault = (ctx: FormContext) =>
  resolveReadingExperience(null, { worldKit: ctx.worldKit, genre: ctx.genre, plannedChapters: ctx.plannedChapters }).experience;

const baseline = (ctx: FormContext) => ctx.saved.experience ?? worldDefault(ctx);

const startKey = (ctx: FormContext) => JSON.stringify([ctx.saved, ctx.published, ctx.readOnlyReason]);
const policyKey = (ctx: FormContext) => JSON.stringify([ctx.published]);

function sameExperience(a: ReadingExperienceV1, b: ReadingExperienceV1) {
  return (
    a.source === b.source &&
    a.recipe === b.recipe &&
    a.interlude === b.interlude &&
    a.effect === b.effect &&
    a.interior === b.interior &&
    a.allowPronouns === b.allowPronouns &&
    JSON.stringify(a.chapters) === JSON.stringify(b.chapters) &&
    sameKit(a.kit, b.kit)
  );
}

const isDirty = (state: FormState, ctx: FormContext) => ctx.saved.damaged === true || !sameExperience(toExperience(state.draft), baseline(ctx));

/** A lock whose open values the edited kit no longer holds is dropped, as the recipes drop theirs: locks constrain the director, not the author. */
function withoutStaleLocks(kit: Kit): Kit {
  const locks = Object.fromEntries(Object.entries(kit.locks).filter(([path, lock]) => lock === "fixed" || directorMay(kit, path, getAt(kit, path))));
  return { ...kit, locks };
}

function settle(state: FormState, ctx: FormContext): FormState {
  const checked = validateReadingExperience(toExperience(state.draft), { plannedChapters: ctx.plannedChapters });
  return checked.success ? { ...state, errors: [], lastValid: checked.value } : { ...state, errors: checked.errors };
}

/** A look chosen whole, settings included: the world's design or a sample. */
function adopt(state: FormState, draft: Draft): FormState {
  return { ...state, draft, chosen: draft, confirm: null };
}

/** A kit chosen alone, as a base or a suggestion: the settings the author has made stay as they are. */
function replaceKit(state: FormState, kit: Kit): FormState {
  return {
    ...state,
    draft: { ...state.draft, source: "custom", recipe: null, kit: structuredClone(kit) },
    chosen: { ...state.chosen, source: "custom", recipe: null, kit: structuredClone(kit) },
    confirm: null,
  };
}

function chooseDesign(state: FormState, target: Target, ctx: FormContext): FormState {
  if (target.kind === "world") return adopt(state, draftOf(worldDefault(ctx)));
  if (target.kind === "recipe") return ctx.customExperiences[target.id] ? adopt(state, draftOf(ctx.customExperiences[target.id]!)) : state;
  const kit = target.kind === "base" ? ctx.bases[target.index]?.kit : ctx.worldDrafts[target.index]?.kit;
  return kit ? replaceKit(state, kit) : state;
}

function losesUnsavedWork(state: FormState, target: Target, ctx: FormContext): boolean {
  if (!isDirty(state, ctx)) return false;
  const next = chooseDesign(state, target, ctx);
  if (sameExperience(toExperience(state.draft), toExperience(next.draft))) return false;
  if (target.kind === "world" || target.kind === "recipe") return true;

  const saved = baseline(ctx);
  return (
    !sameKit(state.draft.kit, state.chosen.kit) ||
    state.draft.source !== saved.source ||
    state.draft.recipe !== saved.recipe
  );
}

export function initialFormState(ctx: FormContext): FormState {
  const base = baseline(ctx);
  return settle(
    {
      draft: draftOf(base),
      chosen: draftOf(base),
      touched: false,
      startedFrom: startKey(ctx),
      startedPolicy: policyKey(ctx),
      confirm: null,
      errors: [],
      lastValid: null,
    },
    ctx,
  );
}

/** The form's state after one action. Switching look while unsaved changes exist asks first; a value that fails validation keeps the last valid experience. */
export function reduceForm(state: FormState, action: FormAction, ctx: FormContext): FormState {
  if (action.type === "reset") return initialFormState(ctx);
  if (action.type === "sync") {
    if (state.startedFrom === startKey(ctx)) return state;
    if (state.startedPolicy !== policyKey(ctx)) return initialFormState(ctx);
    return state.touched && isDirty(state, ctx) ? state : initialFormState(ctx);
  }
  if (action.type === "choose") {
    const touched = { ...state, touched: true };
    return losesUnsavedWork(touched, action.target, ctx)
      ? { ...touched, confirm: action.target }
      : settle(chooseDesign(touched, action.target, ctx), ctx);
  }
  if (action.type === "answer") {
    if (!state.confirm) return state;
    const next = action.replace ? chooseDesign(state, state.confirm, ctx) : state;
    return settle({ ...next, touched: true, confirm: null }, ctx);
  }
  if (action.type === "toggle-chapter") {
    if (!ctx.selectedIllustrationChapters.includes(action.chapter)) return state;
    const chapters = action.checked
      ? [...new Set([...state.draft.chapters, action.chapter])].sort((a, b) => a - b)
      : state.draft.chapters.filter((chapter) => chapter !== action.chapter);
    return settle({ ...state, touched: true, draft: { ...state.draft, chapters } }, ctx);
  }
  if (action.type === "change") {
    const patch = action.patch.interlude === "quiet" ? { effect: "still" as const, ...action.patch } : action.patch;
    const draft = { ...state.draft, ...patch };
    if (patch.interior && patch.interior !== "selected") draft.chapters = [];
    return settle({ ...state, touched: true, draft }, ctx);
  }
  const kit = withoutStaleLocks(setAt(state.draft.kit, action.path, action.value));
  return settle({ ...state, touched: true, draft: { ...state.draft, source: "custom", kit } }, ctx);
}

/** What the design is called and how it reads, in one sentence, for the look as it now stands. */
function describeLook(draft: Draft, ctx: FormContext): { name: string; sentence: string } {
  if (draft.source === "world" || sameKit(draft.kit, ctx.worldKit)) return { name: ctx.worldKit.name, sentence: WORLD_SENTENCE };
  const recipe = ctx.recipes.find(({ id }) => id === draft.recipe);
  if (recipe) {
    const experience = ctx.customExperiences[recipe.id];
    if (experience) {
      const changed = !sameKit(draft.kit, experience.kit);
      return { name: recipe.label, sentence: changed ? `${recipe.sentence} Changed for this story.` : recipe.sentence };
    }
  }
  const matched = ctx.worldDrafts.find((d) => sameKit(d.kit, draft.kit));
  if (matched) return { name: matched.name, sentence: matched.rationale };
  const base = ctx.bases.find((b) => sameKit(b.kit, draft.kit));
  if (base) return { name: base.name, sentence: BASE_SENTENCE };
  return { name: ctx.worldKit.name, sentence: "Changed from the world’s design, for this story only." };
}

function targetLabel(target: Target, ctx: FormContext): string {
  if (target.kind === "world") return "the world’s design";
  if (target.kind === "recipe") return ctx.recipes.find(({ id }) => id === target.id)?.label ?? "a sample";
  if (target.kind === "base") return ctx.bases[target.index]?.name ?? "a base";
  return ctx.worldDrafts[target.index]?.name ?? "a suggestion";
}

function focusIdFor(errors: ReadingExperienceIssue[]): string {
  for (const { field } of errors) {
    let id = idOf(field.replace(/^kit\./, ""));
    if (field === "source" || field === "recipe") id = "rx-mode";
    else if (field === "chapters" || field.startsWith("chapters.")) id = "rx-chapters";
    if (document.getElementById(id)) return id;
  }
  return "rx-errors";
}

function SampleOrnament({ mark }: { mark: string }) {
  const name = markOrnament(mark);
  if (!name) return null;
  const { box, pieces } = ORNAMENTS[name];
  return (
    <svg className={styles.ornament} viewBox={box} aria-hidden="true" focusable="false">
      {pieces.map((p, i) => (
        <path
          key={i}
          d={p.d}
          fill={p.stroke ? "none" : "currentColor"}
          fillRule={p.evenodd ? "evenodd" : undefined}
          stroke={p.stroke ? "currentColor" : undefined}
          strokeWidth={p.stroke ? 1.4 : undefined}
          strokeLinecap={p.stroke ? "round" : undefined}
          transform={p.mirror ? `matrix(-1 0 0 1 ${box.split(" ")[2]} 0)` : undefined}
        />
      ))}
    </svg>
  );
}

function SampleOption({ id, name, line, kit, checked, onChoose }: { id?: string; name: string; line: string; kit: Kit; checked: boolean; onChoose: () => void }) {
  return (
    <label className={styles.sampleOption}>
      <input id={id} type="radio" name="rx-sample" checked={checked} onChange={onChoose} />
      <span className={styles.sampleName}>{name}</span>
      <span className={styles.sampleLine}>{line}</span>
      <span className={styles.sample} style={lookStyle(kit)} {...kitData(kit)} aria-hidden="true">
        <span className={styles.sampleHead}>Chapter one</span>
        <span className={styles.sampleP}>
          <span className={styles.sampleFirst}>{SAMPLE_TEXT[0]}</span>
        </span>
        <span className={`${styles.sampleP} ${styles.sampleIndent}`}>{SAMPLE_TEXT[1]}</span>
        <span className={styles.sceneBreak}>
          <SampleOrnament mark={kit.breaks.scene} />
        </span>
        <span className={styles.sampleP}>{SAMPLE_TEXT[2]}</span>
      </span>
    </label>
  );
}

function Choice<T extends string>({
  id,
  legend,
  hint,
  options,
  value,
  error,
  onChange,
}: {
  id: string;
  legend: string;
  hint?: string;
  options: Option<T>[];
  value: string;
  error?: string;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{legend}</legend>
      {hint ? <p className={styles.hint}>{hint}</p> : null}
      {options.map((option, i) => (
        <label key={option.value} className={styles.option}>
          <input
            id={i === 0 ? id : undefined}
            type="radio"
            name={id}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            aria-describedby={i === 0 && error ? `${id}-error` : undefined}
          />
          <span>
            <span className={styles.optionName}>{option.label}</span>
            {option.hint ? <span className={styles.optionHint}>{option.hint}</span> : null}
          </span>
        </label>
      ))}
      {error ? (
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

function Slider({
  id,
  label,
  hint,
  min,
  max,
  step,
  value,
  error,
  format,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  value: number;
  error?: string;
  format: (value: number) => string;
  onChange: (value: number) => void;
}) {
  return (
    <div className={styles.field}>
      <div className={styles.fieldHead}>
        <label htmlFor={id} className={styles.legend}>
          {label}
        </label>
        <span className={styles.value}>{format(value)}</span>
      </div>
      <p className={styles.hint}>{hint}</p>
      <input
        id={id}
        type="range"
        className={styles.range}
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={format(value)}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {error ? (
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Summary({
  draft,
  look,
  published,
  saved,
  readOnlyReason,
  keptDraft,
}: {
  draft: Draft;
  look: { name: string; sentence: string };
  published: boolean;
  saved: ReadingExperienceFormProps["saved"];
  readOnlyReason: string | null;
  keptDraft: boolean;
}) {
  return (
    <>
      <dl className={styles.summary}>
        <dt>Look</dt>
        <dd>
          <strong>{look.name}.</strong> {look.sentence}
        </dd>
        <dt>Interlude</dt>
        <dd>{labelOf(INTERLUDES, draft.interlude)}</dd>
        <dt>Effect</dt>
        <dd>{draft.interlude === "quiet" ? "None, for a quiet interlude" : labelOf(EFFECTS, draft.effect)}</dd>
        <dt>Pictures inside the book</dt>
        <dd>{interiorSummary(draft)}</dd>
        <dt>Readers may choose pronouns</dt>
        <dd>{draft.allowPronouns ? "Yes" : "No"}</dd>
      </dl>
      {published ? (
        <p className={styles.hint}>Published. The reading experience is fixed for this story.</p>
      ) : keptDraft ? (
        <p className={styles.hint}>
          <strong>Unsaved changes kept.</strong> They cannot be saved while this story is read-only. {readOnlyReason}
        </p>
      ) : (
        <p className={styles.hint}>
          <strong>{saved.damaged ? "Saved experience needs a replacement." : saved.experience ? "Saved reading experience." : "The world’s design is in use."}</strong>{" "}
          {readOnlyReason}
        </p>
      )}
      {saved.unavailable ? (
        <p className={styles.hint}>The saved chapter illustrations are unavailable right now. Your saved settings are kept.</p>
      ) : null}
    </>
  );
}

export function ReadingExperienceForm(props: ReadingExperienceFormProps) {
  const { storyTitle, saved, published: isPublished, readOnlyReason, pending, error, stale, onReload, onDraftChange, onDraftEdit, onSave, recipes, worldDrafts, bases } = props;
  const readOnly = isPublished || readOnlyReason !== null;
  const [state, setState] = useState(() => initialFormState(props));
  const synced = reduceForm(state, { type: "sync" }, props);
  if (synced !== state) setState(synced);
  const [fineOpen, setFineOpen] = useState(false);
  const [focus, setFocus] = useState<{ id: string } | null>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  const sampleGroupRef = useRef<HTMLFieldSetElement>(null);
  const returnFocusToSample = useRef(false);
  const emit = useRef(onDraftChange);

  const { draft } = state;
  const dirty = isDirty(state, props);
  const serverErrors = props.serverErrors ?? NO_ISSUES;
  const allErrors = useMemo(() => [...state.errors, ...serverErrors], [state.errors, serverErrors]);
  const valid = allErrors.length === 0;
  const look = describeLook(draft, props);
  const keptReadOnlyDraft = readOnlyReason !== null && !isPublished && state.touched && dirty;
  const summaryDraft = keptReadOnlyDraft ? draft : draftOf(baseline(props));
  const interiorOptions = props.selectedIllustrationChapters.length ? [...INTERIORS, SELECTED_INTERIOR] : INTERIORS;
  const baseIndex = bases.findIndex(({ kit }) => sameKit(kit, draft.kit));
  const messageFor = (path: string) =>
    allErrors.find((e) => e.field === path || e.field === `kit.${path}` || (path === "chapters" && e.field.startsWith("chapters.")))?.message;
  const dispatch = (action: FormAction) => {
    onDraftEdit?.();
    setState((current) => reduceForm(current, action, props));
  };

  useEffect(() => {
    emit.current = onDraftChange;
  });
  useEffect(() => {
    emit.current(state.lastValid, { dirty, valid, errors: allErrors });
  }, [state.lastValid, allErrors, dirty, valid]);
  useEffect(() => {
    if (!pending && serverErrors.length) document.getElementById(focusIdFor(serverErrors))?.focus();
  }, [pending, serverErrors]);
  useEffect(() => {
    if (focus) document.getElementById(focus.id)?.focus();
  }, [focus]);
  useEffect(() => {
    if (state.confirm) {
      confirmRef.current?.focus();
    } else if (returnFocusToSample.current) {
      returnFocusToSample.current = false;
      const sampleGroup = sampleGroupRef.current;
      const selectedSample = sampleGroup?.querySelector<HTMLInputElement>('input[name="rx-sample"]:checked');
      (selectedSample ?? sampleGroup?.querySelector<HTMLInputElement>('input[name="rx-sample"]'))?.focus();
    }
  }, [state.confirm]);

  function reload() {
    dispatch({ type: "reset" });
    onReload?.();
  }

  function save() {
    if (stale) return;
    if (!valid) {
      setFocus({ id: focusIdFor(allErrors) });
      return;
    }
    if (state.lastValid) onSave(state.lastValid, saved.revision);
  }

  const samples = recipes.map((recipe) => ({
    id: recipe.id,
    name: recipe.label,
    line: recipe.sentence,
    kit: props.customExperiences[recipe.id]?.kit ?? recipe.baseKit,
    target: { kind: "recipe", id: recipe.id } as Target,
    checked: draft.source === "custom" && draft.recipe === recipe.id,
  }));

  const status = isPublished
    ? "Published."
    : readOnly
      ? "Not available to edit."
      : stale
        ? "Saved version changed."
        : saved.unavailable
          ? "Saved, but selected illustrations are unavailable."
          : pending
            ? "Saving…"
            : dirty
              ? "Unsaved changes."
              : saved.experience
                ? "Saved."
                : "Using the world’s design. Nothing is saved for this story yet.";

  const kitChoice = (path: string) => (
    <Choice
      key={path}
      id={idOf(path)}
      legend={VARIABLE_INFO[path].label}
      hint={VARIABLE_INFO[path].effect}
      options={KIT_CHOICES[path].map((v) => ({ value: v, label: valueLabel(path, v) }))}
      value={String(getAt(draft.kit, path))}
      error={messageFor(path)}
      onChange={(value) => dispatch({ type: "design", path, value })}
    />
  );

  return (
    <section className={styles.root} aria-labelledby="rx-heading">
      <div className={styles.head}>
        <h2 className={styles.heading} id="rx-heading">
          Reading experience
        </h2>
        <p className={styles.status} role="status">
          {status}
        </p>
      </div>

      {readOnly ? (
        <Summary
          draft={summaryDraft}
          look={describeLook(summaryDraft, props)}
          published={isPublished}
          saved={saved}
          readOnlyReason={props.readOnlyReason}
          keptDraft={keptReadOnlyDraft}
        />
      ) : (
        <fieldset className={styles.draft} disabled={pending}>
          <fieldset className={styles.group} ref={sampleGroupRef}>
            <legend className={styles.legend}>The look of this story</legend>
            <p className={styles.hint}>Each printed sample uses the same synthetic text. Choosing one changes this story only.</p>
            <div className={styles.samples}>
              <SampleOption
                id="rx-mode"
                name="Use the world’s design"
                line={WORLD_SENTENCE}
                kit={props.worldKit}
                checked={draft.source === "world"}
                onChoose={() => dispatch({ type: "choose", target: { kind: "world" } })}
              />
              {samples.length ? <h3 className={styles.sampleGroupLabel}>Customize this story</h3> : null}
              {samples.map((sample) => (
                <SampleOption
                  key={sample.id}
                  name={sample.name}
                  line={sample.line}
                  kit={sample.kit}
                  checked={sample.checked}
                  onChoose={() => dispatch({ type: "choose", target: sample.target })}
                />
              ))}
            </div>
            <p className={styles.look}>
              <strong>{look.name}.</strong> {look.sentence}
            </p>
          </fieldset>

          {state.confirm ? (
            <div ref={confirmRef} tabIndex={-1} className={styles.confirm} role="group" aria-label="Confirm the change of look">
              <p>{`Switching to ${targetLabel(state.confirm, props)} replaces your unsaved changes to this story’s look.`}</p>
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.button}
                  onClick={() => {
                    returnFocusToSample.current = true;
                    dispatch({ type: "answer", replace: true });
                  }}
                >
                  Replace my changes
                </button>
                <button
                  type="button"
                  className={styles.text}
                  onClick={() => {
                    returnFocusToSample.current = true;
                    dispatch({ type: "answer", replace: false });
                  }}
                >
                  Keep editing
                </button>
              </div>
            </div>
          ) : null}

          <details className={styles.fine} open={fineOpen || allErrors.length > 0} onToggle={(e) => setFineOpen(e.currentTarget.open)}>
            <summary className={styles.fineSummary}>Fine-tune</summary>
            <div className={styles.fineBody}>
              <Choice
                id="rx-interlude"
                legend="Interlude"
                hint="What the reader sees between chapters, once a chapter has closed."
                options={INTERLUDES}
                value={draft.interlude}
                error={messageFor("interlude")}
                onChange={(interlude) => dispatch({ type: "change", patch: { interlude } })}
              />
              {draft.interlude !== "quiet" ? (
                <Choice
                  id="rx-effect"
                  legend="Effect"
                  hint="The effect that moves over a picture while the reader waits."
                  options={EFFECTS}
                  value={draft.effect}
                  error={messageFor("effect")}
                  onChange={(effect) => dispatch({ type: "change", patch: { effect } })}
                />
              ) : null}
              <Choice
                id="rx-interior"
                legend="Pictures inside the book"
                options={interiorOptions}
                value={draft.interior}
                error={messageFor("interior")}
                onChange={(interior) => dispatch({ type: "change", patch: { interior } })}
              />
              {saved.unavailable && draft.interior === "selected" ? (
                <p className={styles.hint} role="status">
                  Selected chapter illustrations are unavailable right now. Your saved choice is kept{draft.chapters.length ? ` (after chapters ${draft.chapters.join(", ")})` : ""}; choose another picture mode and save it before publishing.
                </p>
              ) : null}
              {draft.interior === "selected" ? (
                <fieldset className={styles.group} aria-describedby={messageFor("chapters") ? "rx-chapters-error" : undefined}>
                  <legend className={styles.legend}>Eligible chapters</legend>
                  <p className={styles.hint}>
                    Chapter numbers only; no story details. An illustration is considered after a reader finishes one of these chapters and chooses to continue. The final chapter is not eligible.
                  </p>
                  {props.selectedIllustrationChapters.map((chapter, index) => (
                    <label key={chapter} className={styles.option}>
                      <input
                        id={index === 0 ? "rx-chapters" : `rx-chapter-${chapter}`}
                        type="checkbox"
                        checked={draft.chapters.includes(chapter)}
                        onChange={(event) => dispatch({ type: "toggle-chapter", chapter, checked: event.target.checked })}
                      />
                      <span>
                        <span className={styles.optionName}>Chapter {chapter}</span>
                        <span className={styles.optionHint}>A picture after this chapter, if its scene is safe and eligible.</span>
                      </span>
                    </label>
                  ))}
                  {messageFor("chapters") ? (
                    <p id="rx-chapters-error" className={styles.error}>
                      {messageFor("chapters")}
                    </p>
                  ) : null}
                  <p className={styles.hint}>
                    <strong>Cost and permission:</strong> pictures use the site’s image budget, never a reader’s key. Each one is checked against safe material, the current budget and the world’s permissions; a missing picture will not hold up the story.
                  </p>
                </fieldset>
              ) : null}
              {draft.interior === "existing" ? kitChoice("pictures.frequency") : null}
              <label className={styles.option}>
                <input
                  id="rx-allowPronouns"
                  type="checkbox"
                  checked={draft.allowPronouns}
                  aria-describedby={messageFor("allowPronouns") ? "rx-allowPronouns-error" : undefined}
                  onChange={(e) => dispatch({ type: "change", patch: { allowPronouns: e.target.checked } })}
                />
                <span>
                  <span className={styles.optionName}>Readers may choose pronouns</span>
                  <span className={styles.optionHint}>Off unless you allow it. When it is on, a reader may give their own pronouns for this story.</span>
                </span>
              </label>
              {messageFor("allowPronouns") ? (
                <p id="rx-allowPronouns-error" className={styles.error}>
                  {messageFor("allowPronouns")}
                </p>
              ) : null}
              <p className={styles.hint}>These settings never change the cover, which is chosen and drawn separately.</p>

              <div className={styles.field}>
                <label htmlFor="rx-base" className={styles.legend}>
                  Base
                </label>
                <p className={styles.hint}>The five original kits, set into this world’s name, plate and pictures. Choosing one sets the look from it; your interlude, effect, picture mode and pronouns stay.</p>
                <select
                  id="rx-base"
                  className={styles.select}
                  value={baseIndex < 0 ? "" : baseIndex}
                  onChange={(e) => dispatch({ type: "choose", target: { kind: "base", index: Number(e.target.value) } })}
                >
                  {baseIndex < 0 ? (
                    <option value="" disabled>
                      Choose a base
                    </option>
                  ) : null}
                  {bases.map((base, index) => (
                    <option key={base.name} value={index}>
                      {base.name}
                    </option>
                  ))}
                </select>
              </div>

              {Object.keys(KIT_CHOICES).filter((path) => path !== "pictures.frequency").map(kitChoice)}
              <Slider
                id="rx-paper-vignette"
                label={VARIABLE_INFO["paper.vignette"].label}
                hint={VARIABLE_INFO["paper.vignette"].effect}
                min={0}
                max={1}
                step={0.05}
                value={Number(getAt(draft.kit, "paper.vignette"))}
                format={(v) => `${Math.round(v * 100)}%`}
                error={messageFor("paper.vignette")}
                onChange={(value) => dispatch({ type: "design", path: "paper.vignette", value })}
              />
              <Slider
                id="rx-paper-margin"
                label={VARIABLE_INFO["paper.margin"].label}
                hint={VARIABLE_INFO["paper.margin"].effect}
                min={0.75}
                max={1.5}
                step={0.05}
                value={Number(getAt(draft.kit, "paper.margin"))}
                format={(v) => `${v.toFixed(2)} times today’s`}
                error={messageFor("paper.margin")}
                onChange={(value) => dispatch({ type: "design", path: "paper.margin", value })}
              />
            </div>
          </details>

          <details className={styles.fine}>
            <summary className={styles.fineSummary}>Help me choose</summary>
            <div className={styles.fineBody}>
              <p className={styles.hint}>
                Suggestions are made and chosen on the world’s design page. Saved drafts, when available, appear here; using one changes this story only.
              </p>
              {worldDrafts.length ? (
                <ol className={styles.list}>
                  {worldDrafts.map((suggestion, index) => (
                    <li key={index} className={styles.listRow}>
                      <p>
                        <strong>{suggestion.name}.</strong> {suggestion.rationale}
                      </p>
                      {sameKit(suggestion.kit, draft.kit) ? (
                        <p className={styles.hint}>In use for this story.</p>
                      ) : (
                        <button
                          type="button"
                          className={styles.text}
                          aria-label={`Use ${suggestion.name} for this story`}
                          onClick={() => dispatch({ type: "choose", target: { kind: "draft", index } })}
                        >
                          Use this
                        </button>
                      )}
                    </li>
                  ))}
                </ol>
              ) : null}
            </div>
          </details>

          <div className={styles.save}>
            {allErrors.length ? (
              <div id="rx-errors" role="alert" tabIndex={-1} className={styles.problem}>
                <p>
                  <strong>Fix the marked settings before saving.</strong>
                </p>
                <ul className={styles.problemList}>
                  {allErrors.map((e, i) => (
                    <li key={i}>{e.message}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {stale ? (
              <p role="alert" className={styles.problem}>
                <strong>This story changed. Reload the saved version before publishing.</strong>{" "}
                {onReload ? (
                  <button type="button" className={styles.text} onClick={reload}>
                    Reload the saved version
                  </button>
                ) : null}
              </p>
            ) : error ? (
              <p role="alert" className={styles.problem}>
                <strong>Not saved.</strong> {error}
              </p>
            ) : null}
            <p className={styles.hint}>Saving changes only the reading experience of “{storyTitle}”. The world’s design, its other stories and the cover are not changed.</p>
            <div className={styles.actions}>
              <button type="button" className={styles.button} disabled={!dirty || pending || stale} onClick={save}>
                {pending ? "Saving…" : "Save experience"}
              </button>
            </div>
          </div>
        </fieldset>
      )}
    </section>
  );
}
