import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { requireWorld } from "@/src/auth/access";
import { passageLabel, unitWord } from "@/src/viewer/map";
import { looksFor } from "@/src/viewer/look";
import { getProfile, getRules, passageHref, searchPassages, topLabels, UUID, viewerDb, type ProfileLine } from "@/src/viewer/queries";
import { PROFILE_LABEL, VOICE_LABEL } from "@/src/world/describe";
import { editingEnabled } from "@/src/world/edits";
import { PASSAGES_MAX, PROFILE_FIELDS, VOICE_ASPECTS } from "@/src/world/operations";
import { snapshotToken } from "@/src/world/reducer";
import { AskBar } from "../../ask";
import { ActionForm, Editable } from "../../edit-form";
import { StatusMark } from "../../marks";
import { LastEdit } from "../../last-edit";
import { Masthead } from "../../room";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "Profile" };

type Props = {
  params: Promise<{ worldId: string }>;
  searchParams: Promise<{ find?: string; q?: string; edited?: string }>;
};

export default function ProfilePage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main className={`${s.page} ${s.measure}`} />
        </>
      }
    >
      <Profile {...props} />
    </Suspense>
  );
}

/** Which line a passage search is for: "profile.period", "voice.rhythm", "device.<id>". */
type LineKey = { intent: "profile.set" | "voice.set" | "device.set"; fields: Record<string, string> };

interface LineProps {
  worldId: string;
  id: string;
  label: ReactNode;
  line: ProfileLine | undefined;
  target: LineKey;
  texts: Map<string, string>;
  unit: string;
  editing: boolean;
  find: { id: string; q: string; results: { address: string | null; text: string }[] } | null;
  /** A device's current name, for its editable name field. */
  deviceName?: string;
  extra?: ReactNode;
}

const excerpt = (text: string, max = 320) => (text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, "")}…` : text);

function Passages({ addresses, texts, unit }: { addresses: string[]; texts: Map<string, string>; unit: string }) {
  if (!addresses.length) return null;
  return (
    <ol className={s.samples}>
      {addresses.map((a) => (
        <li key={a}>
          <blockquote>{excerpt(texts.get(a) ?? "")}</blockquote>
          <Link href={passageHref(a)} className={s.link}>
            {passageLabel(a, unit, false)}
          </Link>
        </li>
      ))}
    </ol>
  );
}

function Line({ worldId, id, label, line, target, texts, unit, editing, find, deviceName, extra }: LineProps) {
  const fields = { worldId, ...target.fields };
  const passages = line?.passages ?? [];
  const view = (
    <>
      <h3 className={s.lineLabel}>{label}</h3>
      {line?.text ? <p className={s.lineText}>{line.text}</p> : <p className={s.meta}>Not written yet.</p>}
      {line?.text && !passages.length ? (
        <p className={s.uncited}>
          <StatusMark status="silent" /> Cites no passage yet
        </p>
      ) : null}
    </>
  );
  return (
    <li id={id} className={s.line}>
      {editing ? (
        <Editable fields={fields} intent={target.intent} view={view}>
          <h3 className={s.lineLabel}>{label}</h3>
          {target.intent === "device.set" ? (
            <label className={s.field}>
              <span>Name of the device</span>
              <input name="name" defaultValue={deviceName} required maxLength={120} className={s.input} autoComplete="off" />
            </label>
          ) : null}
          <label className={s.field}>
            <span>Text</span>
            <textarea name="text" defaultValue={line?.text ?? ""} required maxLength={800} rows={4} className={s.input} />
          </label>
          {passages.length ? (
            <fieldset className={s.choices}>
              <legend>Passages it cites (untick to drop one)</legend>
              {passages.map((a) => (
                <label key={a}>
                  <input type="checkbox" name="passages" value={a} defaultChecked /> {passageLabel(a, unit, false)}
                </label>
              ))}
            </fieldset>
          ) : null}
        </Editable>
      ) : (
        view
      )}
      <Passages addresses={passages} texts={texts} unit={unit} />
      {editing && line?.text ? (
        find?.id === id ? (
          <div className={s.finder}>
            <form method="get" action={`/worlds/${worldId}/profile#${id}`} className={s.addRow}>
              <input type="hidden" name="find" value={id} />
              <label className={s.field}>
                <span>Find a passage by its words</span>
                <input name="q" defaultValue={find.q} required className={s.input} autoComplete="off" />
              </label>
              <button type="submit" className={s.button}>
                Search
              </button>
              <Link href={`/worlds/${worldId}/profile#${id}`} className={s.textButton}>
                Close
              </Link>
            </form>
            {find.q && !find.results.length ? <p className={s.meta}>No paragraph has all of those words.</p> : null}
            {find.results.length ? (
              <ol className={s.samples}>
                {find.results.map((r) =>
                  r.address ? (
                    <li key={r.address}>
                      <blockquote>{excerpt(r.text)}</blockquote>
                      {/* The form stays when the passage becomes cited, so its line with Undo stays too. */}
                      <ActionForm fields={{ ...fields, text: line.text, passages: [...passages, r.address] }}>
                        {passages.includes(r.address) ? (
                          <span className={s.meta}>Cited</span>
                        ) : passages.length >= PASSAGES_MAX ? (
                          <span className={s.meta}>Untick one first: {PASSAGES_MAX} at most</span>
                        ) : (
                          <button type="submit" name="intent" value={target.intent} className={s.textButton}>
                            Cite {passageLabel(r.address, unit, false)}
                          </button>
                        )}
                      </ActionForm>
                    </li>
                  ) : null,
                )}
              </ol>
            ) : null}
          </div>
        ) : passages.length < PASSAGES_MAX ? (
          <Link href={`/worlds/${worldId}/profile?find=${id}#${id}`} className={s.textButton}>
            Add a passage
          </Link>
        ) : null
      ) : null}
      {extra}
    </li>
  );
}

async function Profile({ params, searchParams }: Props) {
  await connection();
  const { worldId } = await params;
  const query = await searchParams;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  const editing = editingEnabled();
  const [{ profile, voice, devices, texts }, labels, frame, looks] = await Promise.all([getProfile(db, worldId), topLabels(db, worldId), getRules(db, worldId), looksFor(db, worldId)]);
  const unit = unitWord(labels);
  const findId = typeof query.find === "string" ? query.find : null;
  const q = typeof query.q === "string" ? query.q.slice(0, 200) : "";
  const find = findId ? { id: findId, q, results: q ? await searchPassages(db, worldId, q) : [] } : null;
  const empty = !Object.keys(profile).length && !Object.keys(voice).length && !Object.keys(devices).length;
  const common = { worldId, texts, unit, editing, find };

  return (
    <>
      <Masthead world={world} current="profile" />
      {editing ? <AskBar worldId={worldId} /> : null}
      <main className={`${s.page} ${s.measure}`}>
        {editing ? <LastEdit worldId={worldId} seq={query.edited} /> : null}
        <div>
          <h1 className={s.title}>Profile</h1>
          <p className={s.lede}>
            What this world is and how its book sounds. Each line should cite one to {PASSAGES_MAX} passages from the book; a line without one is
            marked.
          </p>
        </div>
        {empty ? (
          <p className={s.lede}>
            Not drafted yet. Run <code>npm run profile -- --world {worldId}</code> to draft it from the book{editing ? ", or write each line here" : ""}.
          </p>
        ) : null}

        <section className={s.section} aria-labelledby="world">
          <h2 id="world" className={s.heading}>
            The world
          </h2>
          <ol className={s.lines}>
            {PROFILE_FIELDS.map((f) => (
              <Line key={f} {...common} id={`profile.${f}`} label={PROFILE_LABEL[f]} line={profile[f]} target={{ intent: "profile.set", fields: { field: f } }} />
            ))}
          </ol>
        </section>

        <section className={s.section} aria-labelledby="voice">
          <h2 id="voice" className={s.heading}>
            The voice
          </h2>
          <p className={s.meta}>How the book is told. Story devices such as foreshadowing belong to the stories, not the world.</p>
          <ol className={s.lines}>
            {VOICE_ASPECTS.map((a) => (
              <Line key={a} {...common} id={`voice.${a}`} label={VOICE_LABEL[a]} line={voice[a]} target={{ intent: "voice.set", fields: { aspect: a } }} />
            ))}
          </ol>
        </section>

        <section className={s.section} aria-labelledby="devices">
          <h2 id="devices" className={s.heading}>
            Devices the book uses
          </h2>
          <ol className={s.lines}>
            {Object.entries(devices)
              .sort(([, a], [, b]) => a.name.localeCompare(b.name))
              .map(([id, d]) => (
                <Line
                  key={id}
                  {...common}
                  id={`device.${id}`}
                  label={d.name}
                  line={d}
                  target={{ intent: "device.set", fields: { deviceId: id } }}
                  deviceName={d.name}
                  extra={
                    editing ? (
                      <ActionForm fields={{ worldId, deviceId: id }}>
                        <button type="submit" name="intent" value="device.remove" className={s.textButton}>
                          Remove {d.name}
                        </button>
                      </ActionForm>
                    ) : null
                  }
                />
              ))}
          </ol>
          {!Object.keys(devices).length ? <p className={s.meta}>None listed.</p> : null}
          {editing ? (
            <Editable fields={{ worldId }} intent="device.set" label="Add a device" view={<p className={s.meta}>A device the book itself uses, such as letters read aloud.</p>}>
              <label className={s.field}>
                <span>Name of the device</span>
                <input name="name" required maxLength={120} className={s.input} autoComplete="off" />
              </label>
              <label className={s.field}>
                <span>How the book uses it</span>
                <textarea name="text" required maxLength={800} rows={3} className={s.input} />
              </label>
            </Editable>
          ) : null}
        </section>

        <section className={s.section} aria-labelledby="look">
          <h2 id="look" className={s.heading}>
            Look
          </h2>
          <p className={s.meta}>
            How this world&rsquo;s stories look to a reader. The chosen look is recorded in the world&rsquo;s history, so it versions and publishes
            with the world.
          </p>
          {looks.current ? (
            <p>
              <strong>{looks.current.look.name}</strong> <span className={s.meta}>· {looks.current.source}</span>
            </p>
          ) : (
            <p className={s.meta}>None chosen yet.</p>
          )}
          {looks.choices.length ? (
            <ol className={s.lines}>
              {looks.choices.map((c) => (
                <li key={c.choice} className={s.line}>
                  <h3 className={s.lineLabel}>
                    {c.look.name} <span className={s.meta}>· {c.source}</span>
                  </h3>
                  <p className={s.meta}>
                    {c.look.heading.family} headings, {c.look.body.family} text; ink {c.look.colors.ink} on {c.look.colors.ground}. {c.rationale}
                  </p>
                  {editing && looks.current?.source !== c.source ? (
                    <ActionForm fields={{ worldId, choice: c.choice }}>
                      <button type="submit" name="intent" value="look.set" className={s.textButton}>
                        Use this look
                      </button>
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className={s.meta}>No look has been drafted for this world.</p>
          )}
        </section>

        <section className={s.section} aria-labelledby="rules">
          <h2 id="rules" className={s.heading}>
            How the world works
          </h2>
          <p className={s.meta}>
            Rules a new story must respect. A hard rule is a plain condition that could be checked against the world&rsquo;s facts; lore is for
            the writer.
          </p>
          {frame.rules.length ? (
            <ol className={s.lines}>
              {frame.rules.map((r) => {
                const view = (
                  <>
                    <h3 className={s.lineLabel}>{r.binding === "hard" ? "Hard rule" : "Lore"}</h3>
                    <p className={s.lineText}>{r.text}</p>
                  </>
                );
                return (
                  <li key={r.id} className={s.line}>
                    {editing ? (
                      <Editable fields={{ worldId, ruleId: r.id, passages: r.passages, token: ruleToken(r) }} intent="rule.set" view={view}>
                        <RuleFields text={r.text} binding={r.binding} />
                      </Editable>
                    ) : (
                      view
                    )}
                    <Passages addresses={r.passages} texts={frame.texts} unit={unit} />
                    {editing ? (
                      <ActionForm fields={{ worldId, ruleId: r.id, token: ruleToken(r) }}>
                        <button type="submit" name="intent" value="rule.remove" className={s.textButton}>
                          Remove this rule
                        </button>
                      </ActionForm>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className={s.meta}>
              None yet. Run <code>npm run frame -- --world {worldId}</code> to draft them from the book{editing ? ", or add one here" : ""}.
            </p>
          )}
          {editing ? (
            <Editable fields={{ worldId }} intent="rule.set" label="Add a rule" view={<p className={s.meta}>A law, custom or limit of this world.</p>}>
              <RuleFields text="" binding="lore" />
            </Editable>
          ) : null}
        </section>

        {frame.links.length ? (
          <section className={s.section} aria-labelledby="links">
            <h2 id="links" className={s.heading}>
              This world&rsquo;s own ties
            </h2>
            <p className={s.meta}>Kinds of link this book relies on, beyond those every world has. Facts may use them.</p>
            <ul className={s.list}>
              {frame.links.map((l) => (
                <li key={l.name}>
                  <strong>{l.label}</strong>{" "}
                  <span className={s.meta}>
                    {l.from_kinds.join(" or ")} to {l.to_kinds.join(" or ")}
                    {l.holds === "one" ? ", one at a time" : ""}
                    {l.both_ways ? ", both ways" : ""}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </main>
    </>
  );
}

/** A rule's fingerprint, the same the log's copy gives: forms carry it so a stale tab cannot overwrite newer work. */
const ruleToken = (r: { text: string; binding: string; passages: string[] }) => snapshotToken({ text: r.text, binding: r.binding, passages: r.passages });

function RuleFields({ text, binding }: { text: string; binding: string }) {
  return (
    <>
      <label className={s.field}>
        <span>Rule</span>
        <textarea name="text" defaultValue={text} required maxLength={800} rows={3} className={s.input} />
      </label>
      <label className={s.field}>
        <span>Kind</span>
        <select name="binding" defaultValue={binding} className={s.input}>
          <option value="lore">Lore, for the writer</option>
          <option value="hard">Hard rule, a checkable condition</option>
        </select>
      </label>
    </>
  );
}
