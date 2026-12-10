"use client";

import { useActionState } from "react";
import { CAST_DEFAULT_LABEL, CAST_DEFAULTS, PRESENCE_LABEL, PRESENCES } from "@/src/story/cast-policy";
import { CANON_LABEL, CANONS, TONE_LABEL, TONES } from "@/src/story/terms";
import { CANON_FIRMNESS, FIRMNESS_CANONS, INTENTION_ACTS_MAX, INTENTION_NOTE_MAX, INTENTION_PACE_LABEL, INTENTION_PACES, INTENTIONS_MAX, LIMIT_LABEL, LIMIT_RULES, type WorldControls } from "@/src/world/operations";
import { saveControls, type ReadyResult } from "./ready-actions";
import a from "./author.module.css";

/** How firm the book's canon is, in an author's words: which closenesses to the book a story in this world may begin at. */
const FIRMNESS_LABEL: Record<(typeof CANON_FIRMNESS)[number], string> = { fixed: "A fixed backdrop: stories keep close to the books", derailed: "May be derailed: stories may depart from the books", after: "After the books end: every story begins once they are over" };
const ROWS_SPARE = 2;
type Option = { id: string; label: string };

function Packs({ legend, note, name, options, chosen }: { legend: string; note: string; name: string; options: Option[]; chosen: string[] | undefined }) {
  // An empty list is "no restriction": every pack shows as allowed.
  const allowed = chosen?.length ? chosen : options.map((o) => o.id);
  return (
    <fieldset className={a.group}>
      <legend>{legend}</legend>
      <p className={a.hint}>{note}</p>
      <div className={a.checks}>
        {options.map((o) => (
          <label key={o.id} className={a.option}>
            <input type="checkbox" name={name} value={o.id} defaultChecked={allowed.includes(o.id)} />
            <b>{o.label}</b>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Rows({ name, rule, people, rules, current, blank }: { name: string; rule: string; people: Option[]; rules: Option[]; current: { entityId: string; rule: string }[]; blank: string }) {
  const rows = [...current, ...Array.from({ length: ROWS_SPARE }, () => ({ entityId: "", rule: "" }))];
  return (
    <>
      {rows.map((row, i) => (
        <div key={`${row.entityId}${row.rule}${i}`} className={a.pairs}>
          <label className={a.field}>
            <span className="visually-hidden">Who</span>
            <select name={`${name}${i}`} className={a.input} defaultValue={row.entityId}>
              <option value="">{blank}</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className={a.field}>
            <span className="visually-hidden">What is set</span>
            <select name={`${rule}${i}`} className={a.input} defaultValue={row.rule}>
              <option value="">Nothing</option>
              {rules.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      ))}
    </>
  );
}

/** The defaults and limits an author sets for the whole world (Engine H4). What is left alone is the engine's own. */
export function ControlsForm({ worldId, current, genres, authors, looks, people, reaches }: { worldId: string; current: WorldControls; genres: Option[]; authors: Option[]; looks: Option[]; people: Option[]; reaches: string }) {
  const [state, action, pending] = useActionState(saveControls, null as ReadyResult);
  const limits = (current.limits ?? []).slice(0, 10).map((l) => ({ entityId: l.entityId, rule: l.rule }));
  const presence = Object.entries(current.cast?.presence ?? {}).slice(0, 10).map(([entityId, rule]) => ({ entityId, rule }));
  return (
    <form action={action} aria-busy={pending} className={a.controls}>
      <input type="hidden" name="worldId" value={worldId} />
      <Packs legend="Kinds of story" note="The stories readers can ask for here. Leave all checked to offer every kind." name="genre" options={genres} chosen={current.genres} />

      <fieldset className={a.group}>
        <legend>Where a story begins</legend>
        <div className={a.pairs}>
          <label className={a.field}>
            <span>Mood, when a reader chooses none</span>
            <select name="tone" className={a.input} defaultValue={current.tone ?? ""}>
              <option value="">Tense, as we have it</option>
              {TONES.map((t) => (
                <option key={t} value={t}>
                  {TONE_LABEL[t]}
                </option>
              ))}
            </select>
          </label>
          <label className={a.field}>
            <span>Closeness to the books, when a reader chooses none</span>
            <select name="canon" className={a.input} defaultValue={current.canon ?? ""}>
              <option value="">{CANON_LABEL.keep}, as we have it</option>
              {CANONS.map((c) => (
                <option key={c} value={c}>
                  {CANON_LABEL[c]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className={a.field}>
          <span>How firm the books are</span>
          <select name="firmness" className={a.input} defaultValue={current.firmness ?? ""}>
            <option value="">Readers may choose any closeness</option>
            {CANON_FIRMNESS.map((f) => (
              <option key={f} value={f}>
                {FIRMNESS_LABEL[f]}
              </option>
            ))}
          </select>
        </label>
        <p className={a.hint}>
          {CANON_FIRMNESS.map((f) => `${FIRMNESS_LABEL[f].split(":")[0]}: ${FIRMNESS_CANONS[f].map((c) => CANON_LABEL[c].toLowerCase()).join(" or ")}`).join(". ")}.
        </p>
      </fieldset>

      <fieldset className={a.group}>
        <legend>People stories must keep to</legend>
        <p className={a.hint}>Checked by code in every new story, not asked of the writer. Choose a person and what is true of them.</p>
        <Rows name="limitWho" rule="limitRule" people={people} rules={LIMIT_RULES.map((r) => ({ id: r, label: LIMIT_LABEL[r] }))} current={limits} blank="Choose a person" />
      </fieldset>

      <fieldset className={a.group}>
        <legend>How present people are</legend>
        <p className={a.hint}>Where a reader asks for nothing of their own. A reader who sets the cast themselves is not held to this.</p>
        <label className={a.field}>
          <span>The people the book names most</span>
          <select name="castDefault" className={a.input} defaultValue={current.cast?.default ?? ""}>
            <option value="">As the book has them, as we have it</option>
            {CAST_DEFAULTS.map((d) => (
              <option key={d} value={d}>
                {CAST_DEFAULT_LABEL[d]}
              </option>
            ))}
          </select>
        </label>
        <Rows name="presenceWho" rule="presenceHow" people={people} rules={PRESENCES.map((p) => ({ id: p, label: PRESENCE_LABEL[p] }))} current={presence} blank="Choose a person" />
      </fieldset>

      <Packs legend="Authors readers may choose" note="The voices a reader may have the story told in." name="author" options={authors} chosen={current.authors} />
      <Packs legend="Looks readers may be shown" note="The kinds of page the director may draw on." name="look" options={looks} chosen={current.looks} />

      <fieldset className={a.group}>
        <legend>What you want of a story’s course</legend>
        <p className={a.hint}>
          Longer stories are planned act by act, and the planner steers toward this: the themes, the arc you want, where tension should build or ease, what must never be resolved too early. It is read as your wishes, never as orders that
          override a rule the engine checks. Leave it blank and stories are planned as they are.
        </p>
        <label className={a.field}>
          <span>Your intentions</span>
          <textarea name="intentions" className={a.input} rows={5} maxLength={INTENTIONS_MAX} defaultValue={current.intentions?.text ?? ""} />
        </label>
        {Array.from({ length: INTENTION_ACTS_MAX }, (_, i) => {
          const note = current.intentions?.acts?.find((n) => n.act === i + 1);
          return (
            <div key={i} className={a.pairs}>
              <label className={a.field}>
                <span>Act {i + 1}, if you have a note for it</span>
                <input name={`intentionNote${i}`} className={a.input} maxLength={INTENTION_NOTE_MAX} defaultValue={note?.note ?? ""} />
              </label>
              <label className={a.field}>
                <span>Pace of act {i + 1}</span>
                <select name={`intentionPace${i}`} className={a.input} defaultValue={note?.pace ?? ""}>
                  <option value="">As the plan has it</option>
                  {INTENTION_PACES.map((p) => (
                    <option key={p} value={p}>
                      {INTENTION_PACE_LABEL[p]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          );
        })}
      </fieldset>

      <fieldset className={a.group}>
        <legend>New titles</legend>
        <label className={a.option}>
          <input type="checkbox" name="approval" defaultChecked={current.approval === true} />
          <b>Hold new titles for my approval</b>
          <small>A title stays off the shelf until you approve it on the title desk.</small>
        </label>
      </fieldset>

      <div className={a.actions}>
        <button type="submit" className={a.button} disabled={pending}>
          {pending ? "Saving…" : "Save defaults and limits"}
        </button>
        {state?.ok ? <span className={a.hint}>Saved.</span> : null}
      </div>
      <p className={a.hint}>{reaches}</p>
      {state?.ok === false ? (
        <p className={a.problem} role="alert">
          <strong>Not saved.</strong> {state.error}
        </p>
      ) : null}
    </form>
  );
}
