"use client";

import { useActionState, useState, useSyncExternalStore } from "react";
import { ask } from "./actions";
import { LISTING_BLOCKS, TAKEN_DOWN, WHO_CAN_READ, type ListingBlock } from "@/src/publishing/messages";
import { chooseRating, confirmSourceRights, markWorldReady, publishVersion, rollBackToVersion, setDiscoveryListing, setWorldVisibility, takeOffShelf, type ReadyResult } from "./ready-actions";
import { RIGHTS } from "./rights-options";
import a from "./author.module.css";

function Problem({ error }: { error: string | undefined }) {
  return error ? (
    <p className={a.problem} role="alert">
      <strong>Not saved.</strong> {error}
    </p>
  ) : null;
}

export function RatingForm({ worldId, options, current, suggested }: { worldId: string; options: { value: string; label: string }[]; current: string | null; suggested: string | null }) {
  const [state, action, pending] = useActionState(chooseRating, null);
  return (
    <form action={action} aria-busy={pending} className={a.ratingForm}>
      <input type="hidden" name="worldId" value={worldId} />
      <fieldset>
        <legend className="visually-hidden">Who stories in this world are suitable for</legend>
        <div className={a.options}>
          {options.map((r) => (
            <label key={r.value} className={a.option}>
              <input type="radio" name="rating" value={r.value} defaultChecked={current === r.value} required />
              <b>{r.label}</b>
              {suggested === r.value ? <small>Our suggestion, from the reading above</small> : null}
            </label>
          ))}
        </div>
      </fieldset>
      <div className={a.actions}>
        <button type="submit" className={a.button} disabled={pending}>
          {pending ? "Saving…" : current ? "Change the rating" : "Use this rating"}
        </button>
        {state?.ok ? <span className={a.hint}>Saved.</span> : null}
      </div>
      <Problem error={state?.ok === false ? state.error : undefined} />
    </form>
  );
}

export function MarkReady({ worldId, name, missing }: { worldId: string; name: string; missing: string | null }) {
  const [state, action, pending] = useActionState(markWorldReady, null);
  return (
    <form action={action} aria-busy={pending} className={a.go}>
      <input type="hidden" name="worldId" value={worldId} />
      <button type="submit" className={a.button} disabled={pending || Boolean(missing)}>
        {pending ? "Marking…" : `Mark ${name} ready`}
      </button>
      {missing ? (
        <p className={a.hint}>
          <b>{missing}</b>
        </p>
      ) : null}
      <Problem error={state?.ok === false ? state.error : undefined} />
    </form>
  );
}

export function TakeOffShelf({ worldId, name }: { worldId: string; name: string }) {
  const [state, action, pending] = useActionState(takeOffShelf, null);
  return (
    <form action={action} aria-busy={pending} className={a.answer}>
      <input type="hidden" name="worldId" value={worldId} />
      <button type="submit" className={a.textButton} disabled={pending}>
        {pending ? "Taking it off…" : "Take it off the shelf"}
      </button>
      <p className={a.hint}>No new story begins in {name} until you mark it ready again. Stories already begun keep going.</p>
      <Problem error={state?.ok === false ? state.error : undefined} />
    </form>
  );
}

export function PublishVersion({ worldId }: { worldId: string }) {
  const [state, action, pending] = useActionState(publishVersion, null);
  return (
    <form action={action} aria-busy={pending} className={a.publish}>
      <input type="hidden" name="worldId" value={worldId} />
      <label className={a.field}>
        <span>Name this version</span>
        <input key={state?.ok ? "saved" : "editing"} name="label" required maxLength={120} autoComplete="off" className={a.input} placeholder="e.g. After the first read-through" />
      </label>
      <button type="submit" className={a.button} disabled={pending}>
        {pending ? "Publishing…" : "Publish this version"}
      </button>
      {state?.ok ? <span className={a.hint}>Published.</span> : null}
      <Problem error={state?.ok === false ? state.error : undefined} />
    </form>
  );
}

/** One published version's way back: it is published again, so stories begun from now read it. */
export function RollBack({ worldId, version }: { worldId: string; version: number }) {
  const [state, action, pending] = useActionState(rollBackToVersion, null);
  return (
    <form action={action} aria-busy={pending}>
      <input type="hidden" name="worldId" value={worldId} />
      <input type="hidden" name="version" value={version} />
      <button type="submit" className={a.textButton} disabled={pending}>
        {pending ? "Rolling back…" : "Roll back to this version"}
      </button>
      <Problem error={state?.ok === false ? state.error : undefined} />
    </form>
  );
}

/** One field under the overview: an instruction the model turns into proposed changes, which wait for a yes. */
export function SayItForm({ worldId }: { worldId: string }) {
  const [state, action, pending] = useActionState(ask, null);
  return (
    <form action={action} aria-busy={pending} className={a.sayIt}>
      <input type="hidden" name="worldId" value={worldId} />
      <input type="hidden" name="back" value="questions" />
      <label className={a.field}>
        <span>Say it in your own words</span>
        <input name="instruction" required maxLength={1000} autoComplete="off" className={a.input} placeholder="e.g. Rosa is Rosalind Marsh, the younger sister; list her as Rosa Marsh." />
      </label>
      <button type="submit" className={a.button} disabled={pending}>
        {pending ? "Sending…" : "Send"}
      </button>
      <Problem error={state?.error} />
    </form>
  );
}

const noop = () => () => {};
/** This site's own address, which only the browser knows; empty while the server renders. */
const useOrigin = () => useSyncExternalStore(noop, () => window.location.origin, () => "");

/** The link to send, with a Copy button. */
function SendLink({ path }: { path: string }) {
  const origin = useOrigin();
  const [copied, setCopied] = useState(false);
  const link = `${origin}${path}`;
  return (
    <div className={a.linkRow}>
      <label className={a.field}>
        <span>Link to send</span>
        <input className={a.input} readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
      </label>
      <button
        type="button"
        className={a.textButton}
        onClick={() => {
          void navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false));
        }}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

/** A book the world is built from whose rights no author has confirmed: its author answers the rights question again, and the answer is recorded with their name and the time. */
export function ConfirmRights({ worldId, sources }: { worldId: string; sources: { id: string; title: string }[] }) {
  return (
    <>
      <p className={a.hint}>A world can be open to others only once its author has confirmed the rights to each of its books. Your name and the time are kept with each answer.</p>
      {sources.map((source) => (
        <ConfirmRightsForm key={source.id} worldId={worldId} source={source} />
      ))}
    </>
  );
}

function ConfirmRightsForm({ worldId, source }: { worldId: string; source: { id: string; title: string } }) {
  const [state, action, pending] = useActionState(confirmSourceRights, null);
  return (
    <form action={action} aria-busy={pending} className={a.ratingForm}>
      <input type="hidden" name="worldId" value={worldId} />
      <input type="hidden" name="workId" value={source.id} />
      <fieldset>
        <legend>Whose book “{source.title}” is</legend>
        <div className={a.options}>
          {RIGHTS.map((o) => (
            <label key={o.value} className={a.option}>
              <input type="radio" name="rights" value={o.value} required />
              <b>{o.title}</b>
              <small>{o.note}</small>
            </label>
          ))}
        </div>
      </fieldset>
      <div className={a.actions}>
        <button type="submit" className={a.button} disabled={pending}>
          {pending ? "Saving…" : "Confirm the rights"}
        </button>
        {state?.ok ? <span className={a.hint}>Confirmed.</span> : null}
      </div>
      <Problem error={state?.ok === false ? state.error : undefined} />
    </form>
  );
}

/** Who can read the world, with the link to send once it is open. `takenDown`: an admin closed it, so there is nothing to choose. */
export function WhoCanRead({ worldId, current, shareKey, worldPath, takenDown }: { worldId: string; current: string; shareKey: string | null; worldPath: string | null; takenDown: boolean }) {
  const [state, action, pending] = useActionState((_: ReadyResult, form: FormData) => setWorldVisibility(String(form.get("worldId")), String(form.get("visibility"))), null);
  if (takenDown) return <p className={a.lede}>{TAKEN_DOWN}</p>;
  const path = current === "unlisted" && shareKey ? `/s/${shareKey}` : current === "public" ? worldPath : null;
  return (
    <>
      <form action={action} aria-busy={pending} className={a.ratingForm}>
        <input type="hidden" name="worldId" value={worldId} />
        <fieldset>
          <legend className="visually-hidden">Who can read stories set in this world</legend>
          <div className={a.options}>
            {WHO_CAN_READ.map((o) => (
              <label key={o.value} className={a.option}>
                <input type="radio" name="visibility" value={o.value} defaultChecked={current === o.value} required />
                <b>{o.label}</b>
                <small>{o.note}</small>
              </label>
            ))}
          </div>
        </fieldset>
        <div className={a.actions}>
          <button type="submit" className={a.button} disabled={pending}>
            {pending ? "Saving…" : "Save who can read it"}
          </button>
          {state?.ok ? <span className={a.hint}>Saved.</span> : null}
        </div>
        <Problem error={state?.ok === false ? state.error : undefined} />
      </form>
      {path ? (
        <div className={a.answer}>
          <SendLink path={path} />
          <p className={a.hint}>
            {current === "unlisted" ? "Only people you send this link to can begin a story. " : "It is on the front page, and anyone can begin a story. "}
            Making it private hides it again at once, for everyone but you, including stories already begun in it. Nothing is deleted, and opening it again brings it all back.
          </p>
        </div>
      ) : null}
    </>
  );
}

/** The author's choice on search listing: one option, shown as the other choices on this page are. `blocks`: what keeps the world from being listed yet; none when it may be. */
export function DiscoveryForm({ worldId, listed, current, blocks, generation }: { worldId: string; listed: boolean; current: boolean; blocks: ListingBlock[]; generation: number }) {
  const [state, action, pending] = useActionState(setDiscoveryListing, null);
  const listable = blocks.length === 0;
  return (
    <form action={action} aria-busy={pending} className={a.ratingForm}>
      <input type="hidden" name="worldId" value={worldId} />
      <input type="hidden" name="generation" value={generation} />
      <fieldset disabled={!listable || pending}>
        <legend className="visually-hidden">Whether search engines may list this world’s sample stories</legend>
        <div className={a.options}>
          <label className={a.option}>
            <input type="checkbox" name="listed" defaultChecked={current} aria-describedby="search-note" />
            <b>Let search engines list this world’s sample stories</b>
            <small>The back cover of each sample story anyone can already read without an account may then appear in search results. The first chapter stays readable without an account but is not listed.</small>
          </label>
        </div>
      </fieldset>
      <div id="search-note" className={a.hint}>
        {listable ? (
          <p>Untick it and the samples leave our sitemap at once. Search engines may keep copies for a while.</p>
        ) : (
          <>
            <p>Not yet, so its samples stay out of our sitemap:</p>
            <ul className={a.facts}>
              {blocks.map((b) => {
                const { say, fix } = LISTING_BLOCKS[b];
                return (
                  <li key={b}>
                    <span>{say}</span>
                    {fix ? (
                      <a href={fix.href} className={a.link}>
                        {fix.text}
                      </a>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
      {listed && !current ? (
        <p className={a.hint}>
          <b>This choice no longer holds.</b> The world changed after you made it: its rating, its ready mark, who can read it, or its books. {listable ? "Tick it again to allow it." : "Fix what is listed above, then tick it again."}
        </p>
      ) : null}
      <div className={a.actions}>
        <button type="submit" className={a.button} disabled={pending || !listable}>
          {pending ? "Saving…" : "Save this choice"}
        </button>
        {state?.ok ? <span className={a.hint}>Saved.</span> : null}
      </div>
      <Problem error={state?.ok === false ? state.error : undefined} />
    </form>
  );
}
