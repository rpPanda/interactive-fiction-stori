"use client";

import { useActionState, useState } from "react";
import { changeBackCover, changeTags, decideTitle, resolveFlag, shelveMine, type DeskForm } from "./desk-actions";
import type { StoryTags } from "@/src/story/tags";
import a from "./author.module.css";

function Problem({ state }: { state: DeskForm }) {
  return state?.ok === false ? (
    <p className={a.problem} role="alert">
      <strong>Not saved.</strong> {state.error}
    </p>
  ) : null;
}

/** One decision about a title: approve it, take it off the shelf, or put it back. */
export function Decide({ worldId, planId, status, label, pendingLabel }: { worldId: string; planId: string; status: "approved" | "unlisted" | ""; label: string; pendingLabel: string }) {
  const [state, action, pending] = useActionState(decideTitle, null as DeskForm);
  return (
    <form action={action} aria-busy={pending}>
      <input type="hidden" name="worldId" value={worldId} />
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="status" value={status} />
      <button type="submit" className={a.textButton} disabled={pending}>
        {pending ? pendingLabel : label}
      </button>
      <Problem state={state} />
    </form>
  );
}

/** The back cover's words, as the author may change them. The new words are checked against what the story keeps for its end before they are kept. */
export function BackCover({ worldId, planId, blurb, stakes, own }: { worldId: string; planId: string; blurb: string; stakes: string; own: boolean }) {
  const [state, action, pending] = useActionState(changeBackCover, null as DeskForm);
  return (
    <details className={a.deskEdit}>
      <summary>{own ? "Change your back cover" : "Change the back cover"}</summary>
      <form action={action} aria-busy={pending} className={a.deskEdit}>
        <input type="hidden" name="worldId" value={worldId} />
        <input type="hidden" name="planId" value={planId} />
        <label className={a.field}>
          <span>The paragraph readers read before the first page</span>
          <textarea name="blurb" required maxLength={1200} defaultValue={blurb} className={a.input} />
        </label>
        <label className={a.field}>
          <span>What is at stake, in one line</span>
          <input name="stakes" required maxLength={400} defaultValue={stakes} className={a.input} />
        </label>
        <div className={a.actions}>
          <button type="submit" className={a.button} disabled={pending}>
            {pending ? "Checking it…" : "Keep these words"}
          </button>
          {own ? (
            <button type="submit" name="restore" value="1" formNoValidate className={a.textButton} disabled={pending}>
              Go back to the words it was written with
            </button>
          ) : null}
          {state?.ok ? <span className={a.hint}>Saved.</span> : null}
        </div>
        <p className={a.hint}>The words are read for anything that gives away what the story keeps for its end, as the plan’s own were, before readers see them.</p>
        <Problem state={state} />
      </form>
    </details>
  );
}

/** The author may replace a title's planned tags, or restore the tags its plan supplied. */
export function TitleTags({ worldId, planId, tags, own, groups }: {
  worldId: string;
  planId: string;
  tags?: StoryTags;
  own: boolean;
  groups: readonly { key: keyof StoryTags; label: string; options: readonly string[] }[];
}) {
  const [state, action, pending] = useActionState(changeTags, null as DeskForm);
  const [selected, setSelected] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(groups.map(({ key }) => [key, tags?.[key] ?? []])),
  );
  return (
    <details className={a.deskEdit}>
      <summary>{own ? "Change this title’s tags" : "Set this title’s tags"}</summary>
      <form action={action} aria-busy={pending} className={a.deskEdit}>
        <input type="hidden" name="worldId" value={worldId} />
        <input type="hidden" name="planId" value={planId} />
        <p className={a.hint}>Choose 2–3 moods, one pace, era, stakes and ending, 1–2 kinds and themes. Other groups are optional; the world’s rating and tag limits are checked before saving.</p>
        <div className={a.tagGroups}>
          {groups.map(({ key, label, options }) => (
            <fieldset key={key} className={a.tagGroup}>
              <legend>{label}</legend>
              <div className={a.tagOptions}>
                {options.map((option) => (
                  <label key={option} className={a.tagOption}>
                    <input
                      type="checkbox"
                      name={key}
                      value={option}
                      checked={selected[key]?.includes(option) ?? false}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setSelected((current) => ({
                          ...current,
                          [key]: checked
                            ? [...(current[key] ?? []), option]
                            : (current[key] ?? []).filter((value) => value !== option),
                        }));
                      }}
                    />
                    {option}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
        <div className={a.actions}>
          <button type="submit" className={a.button} disabled={pending}>{pending ? "Saving…" : "Save tags"}</button>
          {own ? <button type="submit" name="restore" value="1" formNoValidate className={a.textButton} disabled={pending}>Use the tags from the plan</button> : null}
          <span className={a.hint} role="status">{state?.ok ? "Saved." : ""}</span>
        </div>
        <Problem state={state} />
      </form>
    </details>
  );
}

/** Puts one of the author's own stories on the shelf as a title. */
export function Shelve({ worldId, stories }: { worldId: string; stories: { storyId: string; title: string; chapters: number }[] }) {
  const [state, action, pending] = useActionState(shelveMine, null as DeskForm);
  return (
    <form action={action} aria-busy={pending} className={a.controls}>
      <input type="hidden" name="worldId" value={worldId} />
      <label className={a.field}>
        <span>One of your stories in this world</span>
        <select name="storyId" required className={a.input} defaultValue="">
          <option value="" disabled>
            Choose a story
          </option>
          {stories.map((s) => (
            <option key={s.storyId} value={s.storyId}>
              {s.title} ({s.chapters} {s.chapters === 1 ? "chapter" : "chapters"} written)
            </option>
          ))}
        </select>
      </label>
      <div className={a.actions}>
        <button type="submit" className={a.button} disabled={pending}>
          {pending ? "Shelving…" : "Put it on the shelf"}
        </button>
        {state?.ok ? <span className={a.hint}>It is on the shelf; readers can open it once its first chapter and the choices after it are in place.</span> : null}
      </div>
      <Problem state={state} />
    </form>
  );
}

/** One finding of the output check on a chapter a reader had read: let the story stand, or take it down. */
export function Flagged({ worldId, reportId, takenDown }: { worldId: string; reportId: string; takenDown: boolean }) {
  const [state, action, pending] = useActionState(resolveFlag, null as DeskForm);
  return (
    <form action={action} aria-busy={pending} className={a.deskEdit}>
      <input type="hidden" name="worldId" value={worldId} />
      <input type="hidden" name="reportId" value={reportId} />
      <div className={a.actions}>
        <button type="submit" name="intent" value="dismiss" className={a.textButton} disabled={pending}>
          {takenDown ? "Settled" : "Let it stand"}
        </button>
        {takenDown ? null : (
          <button type="submit" name="intent" value="takedown" className={a.textButton} disabled={pending}>
            Take the story down
          </button>
        )}
      </div>
      <Problem state={state} />
    </form>
  );
}
