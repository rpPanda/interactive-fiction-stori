import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { namesPattern } from "@/src/viewer/highlight";
import { getEntityPresence, KINDS, passageLabel, unitWord } from "@/src/viewer/map";
import { getEntity, listNames, passageHref, UUID, viewerDb } from "@/src/viewer/queries";
import { getCharacterRelationships, pairKey, standingList, type Standings } from "@/src/viewer/relationships";
import { standingWords } from "@/src/world/describe";
import { editingEnabled } from "@/src/world/edits";
import { AskBar } from "../../../ask";
import { ChartSkeleton, PresenceChart } from "../../../chart";
import { ActionForm, Editable } from "../../../edit-form";
import { EntityFacts } from "../../../entity-facts";
import { EntitySheet } from "../../../entity-sheet";
import { LastEdit } from "../../../last-edit";
import { Legend, StatusMark } from "../../../marks";
import { Prose } from "../../../prose";
import { Masthead } from "../../../room";
import s from "../../../viewer.module.css";
import { editSource } from "../../../wording";

export const metadata: Metadata = { title: "Entity" };

type Props = { params: Promise<{ worldId: string; entityId: string }>; searchParams: Promise<{ edited?: string }> };

const PER_PART = 3;

export default function EntityPage({ params, searchParams }: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={s.page}>
            <ChartSkeleton />
          </main>
        </>
      }
    >
      <Entity params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Entity({ params, searchParams }: Props) {
  await connection();
  const { worldId, entityId } = await params;
  if (!UUID.test(worldId) || !UUID.test(entityId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  const found = await getEntity(db, worldId, entityId);
  if (!found) notFound();
  const { entity, aliases, first, origin, merged } = found;
  const { columns, cells, byColumn } = await getEntityPresence(db, worldId, entityId);
  const names = namesPattern([entity.name, ...aliases.map((a) => a.alias)]);
  const kindParam = entity.kind === "character" ? "" : `kind=${entity.kind}&`;
  const mapHref = (columnId: string) => `/worlds/${worldId}/map?${kindParam}cell=${entityId}.${columnId}#passages`;
  const unit = unitWord(columns.map((c) => c.label));
  const titled = columns.some((c) => c.title);
  const kindLabel = KINDS.find((k) => k.kind === entity.kind)?.label ?? entity.kind;
  const editing = editingEnabled() && entity.status === "active";
  const ids = { worldId, entityId };
  const sameKind = editing ? (await listNames(db, worldId, entity.kind)).filter((n) => n !== entity.name) : [];
  const personas = ((await db.selectFrom("world_derived").select("personas").where("world_id", "=", worldId).executeTakeFirst())?.personas ?? {}) as Record<string, string>;
  const wornBy = personas[entityId] ? await db.selectFrom("entity").select(["id", "name"]).where("world_id", "=", worldId).where("id", "=", personas[entityId]).executeTakeFirst() : undefined;
  const relationships = entity.kind === "character" ? await getCharacterRelationships(db, worldId, entityId) : [];
  const words = (now: Standings) => standingWords(standingList(now)) || "shows nothing yet";
  const row = { id: entity.id, name: entity.name, kind: entity.kind, description: entity.description, mentions: entity.mention_count, cells, status: [] };

  return (
    <>
      <Masthead world={world} current={entity.kind === "place" ? "places" : entity.kind === "character" ? "people" : undefined} />
      {editingEnabled() ? <AskBar worldId={worldId} entity={{ id: entityId, name: entity.name }} /> : null}
      <main id="main" className={`${s.page} ${s.measure}`}>
        {editingEnabled() ? <LastEdit worldId={worldId} seq={(await searchParams).edited} /> : null}
        {editing ? (
          <div className={s.head}>
            <Editable fields={ids} intent="rename" label="Rename" view={<h1 className={s.title}>{entity.name}</h1>}>
              <label className={s.field}>
                <span>Name</span>
                <input name="name" defaultValue={entity.name} required maxLength={120} className={s.input} autoComplete="off" />
              </label>
              <p className={s.meta}>The old name stays as one of its names, so its mentions still count.</p>
            </Editable>
            <Editable
              fields={ids}
              intent="describe"
              label="Edit description"
              view={<p className={s.lede}>{entity.description || <span className={s.meta}>No description.</span>}</p>}
            >
              <label className={s.field}>
                <span>Description, one line</span>
                <textarea name="description" defaultValue={entity.description} maxLength={200} rows={2} className={s.input} />
              </label>
            </Editable>
          </div>
        ) : (
          <div>
            <h1 className={s.title}>{entity.name}</h1>
            <p className={s.lede}>{entity.description}</p>
          </div>
        )}

        <div className={s.toolbar}>
          <Legend statuses={[]} unit={unit} />
        </div>
        <PresenceChart
          worldId={worldId}
          kindLabel={entity.name}
          columns={columns}
          rows={[row]}
          namedOnce={[]}
          showOnce={false}
          cellHref={(_, c) => `#part-${c}`}
          onceHref=""
          bare
        />
        {titled ? (
          <ol className={s.key} aria-label={`The ${columns.length} ${unit}s`}>
            {columns.map((c) => (
              <li key={c.id}>
                <b>{c.index}</b>
                {c.title ?? c.label}
              </li>
            ))}
          </ol>
        ) : (
          <p className={s.meta}>
            {columns.length} {unit}s, numbered across the top. Each inked {unit} jumps to its passages below.
          </p>
        )}

        <dl className={s.facts}>
          <dt>Kind</dt>
          <dd>
            <Link href={`/worlds/${worldId}/map${entity.kind === "character" ? "" : `?kind=${entity.kind}`}`} className={s.link}>
              {kindLabel}
            </Link>
          </dd>
          <dt>Mentions</dt>
          <dd>
            {entity.mention_count} across {cells.size} of {columns.length} {unit}s
          </dd>
          {entity.status !== "active" ? (
            <>
              <dt>Status</dt>
              <dd>
                {entity.status === "merged" ? "Joined" : "Left out"}
                {merged ? (
                  <>
                    {" into "}
                    <Link href={`/worlds/${worldId}/entities/${merged.id}`} className={s.link}>
                      {merged.name}
                    </Link>
                  </>
                ) : null}
              </dd>
            </>
          ) : null}
          {origin ? (
            <>
              <dt>Where it came from</dt>
              <dd>{editSource(origin.actor)}</dd>
            </>
          ) : null}
        </dl>

        <section className={s.section} aria-labelledby="names">
          <h2 id="names" className={s.heading}>
            Also called
          </h2>
          {editing ? (
            <ActionForm fields={ids} className={s.namesForm}>
              {aliases.length ? <Names aliases={aliases} editing /> : <p className={s.meta}>No other names.</p>}
              <div className={s.addRow}>
                <label className={s.field}>
                  <span>Add a name it goes by</span>
                  <input name="alias" maxLength={120} className={s.input} autoComplete="off" />
                </label>
                <button type="submit" name="intent" value="alias.add" className={s.button}>
                  Add name
                </button>
              </div>
            </ActionForm>
          ) : aliases.length ? (
            <Names aliases={aliases} editing={false} />
          ) : (
            <p className={s.meta}>No other names.</p>
          )}
        </section>

        {editing ? (
          <section className={s.section} aria-labelledby="changes">
            <h2 id="changes" className={s.heading}>
              Changes
            </h2>
            <div className={s.ledger}>
              <Editable
                fields={ids}
                intent="merge"
                label="Join them"
                save="Preview"
                className={s.ledgerEdit}
                view={<p>Merge into another {entity.kind}: its names and mentions move there.</p>}
              >
                <label className={s.field}>
                  <span>Into</span>
                  <input name="into" list="same-kind" required className={s.input} autoComplete="off" />
                </label>
                <datalist id="same-kind">
                  {sameKind.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
              </Editable>
              <Editable
                fields={ids}
                intent="split"
                label="Separate"
                save="Preview"
                className={s.ledgerEdit}
                view={<p>Split some of its names off into a new {entity.kind}.</p>}
              >
                <label className={s.field}>
                  <span>The new {entity.kind}&rsquo;s name</span>
                  <input name="name" required maxLength={120} className={s.input} autoComplete="off" />
                </label>
                {aliases.length ? (
                  <fieldset className={s.choices}>
                    <legend>Names that move with it</legend>
                    {aliases.map((a) => (
                      <label key={a.alias}>
                        <input type="checkbox" name="aliases" value={a.alias} /> {a.alias} <span className={s.meta}>{a.mention_count}</span>
                      </label>
                    ))}
                  </fieldset>
                ) : null}
                <label className={s.field}>
                  <span>Description, one line</span>
                  <input name="description" maxLength={200} className={s.input} autoComplete="off" />
                </label>
              </Editable>
              {entity.kind === "character" ? (
                <Editable
                  fields={ids}
                  intent="persona"
                  label={wornBy ? "Change" : "Say who"}
                  save="Save"
                  className={s.ledgerEdit}
                  view={
                    <p>
                      {wornBy
                        ? `A persona worn by ${wornBy.name}: facts about it are facts about them, feelings stay with the persona.`
                        : `Is this a disguise someone wears? Facts about it then count for them; feelings toward it stay with it.`}
                    </p>
                  }
                >
                  <label className={s.field}>
                    <span>Worn by (empty ends the disguise)</span>
                    <input name="wearer" list="same-kind" defaultValue={wornBy?.name ?? ""} className={s.input} autoComplete="off" />
                  </label>
                </Editable>
              ) : null}
              <Editable
                fields={ids}
                intent="retire"
                label="Leave it out"
                save="Leave out"
                className={s.ledgerEdit}
                view={<p>Retire it: it leaves the map and stops counting mentions. It can be restored.</p>}
              >
                <label className={s.field}>
                  <span>Why</span>
                  <input name="reason" required maxLength={200} className={s.input} autoComplete="off" />
                </label>
              </Editable>
            </div>
          </section>
        ) : null}
        {editingEnabled() && entity.status === "retired" ? (
          <ActionForm fields={ids} className={s.addRow}>
            <p>Left out. It is off the map and counts no mentions.</p>
            <button type="submit" name="intent" value="restore" className={s.button}>
              Restore
            </button>
          </ActionForm>
        ) : null}

        {relationships.length ? (
          <section className={s.section} aria-labelledby="relationships">
            <h2 id="relationships" className={s.heading}>
              Relationships
            </h2>
            <p className={s.meta}>Where each stands at the end of the book, from the moments it shows.</p>
            <ol className={s.ledger}>
              {relationships.map((r) => (
                <li key={r.id} className={s.ledgerRow}>
                  <Link href={`/worlds/${worldId}/pairs/${pairKey(entityId, r.id).replace(".", "/")}`} className={s.link}>
                    {r.name}
                  </Link>
                  <div>
                    <p>
                      {entity.name} {words(r.mine)}
                    </p>
                    <p className={s.meta}>
                      {r.name} {words(r.theirs)}
                    </p>
                  </div>
                  <span className={`${s.num} ${s.meta}`}>
                    {r.count} {r.count === 1 ? "moment" : "moments"}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        <Suspense fallback={<p className={s.meta}>Finding the sheet…</p>}>
          <EntitySheet worldId={worldId} entityId={entityId} kind={entity.kind} unit={unit} editing={editing} />
        </Suspense>

        <Suspense fallback={<p className={s.meta}>Finding facts…</p>}>
          <EntityFacts worldId={worldId} entityId={entityId} name={entity.name} unit={unit} editing={editing} />
        </Suspense>

        <section className={s.section} aria-labelledby="first">
          <h2 id="first" className={s.heading}>
            First appearance
          </h2>
          {first ? (
            <div className={s.passage}>
              <blockquote>
                <Prose text={first.text} names={names} />
              </blockquote>
              {first.address ? (
                <Link href={passageHref(first.address, { worldId, entityId })} className={s.link}>
                  {passageLabel(first.address, unit, false)}
                </Link>
              ) : null}
            </div>
          ) : (
            <p className={s.meta}>No passage names {entity.name}.</p>
          )}
        </section>

        {columns
          .filter((c) => byColumn.has(c.id))
          .map((c) => {
            // The first appearance is already shown above; the part's list starts after it.
            const passages = byColumn.get(c.id)!.filter((p) => p.id !== first?.id);
            return (
              <section key={c.id} id={`part-${c.id}`} className={s.section} aria-label={`${entity.name} in ${c.label}`}>
                <div className={s.panelHead}>
                  <h2 className={s.heading}>{c.label}</h2>
                  <span className={s.meta}>
                    {cells.get(c.id)} {cells.get(c.id) === 1 ? "mention" : "mentions"}
                  </span>
                </div>
                {passages.length ? (
                  <ol className={s.passages}>
                    {passages.slice(0, PER_PART).map((p) => (
                      <li key={p.id} className={s.passage}>
                        <blockquote>
                          <Prose text={p.text} names={names} />
                        </blockquote>
                        {p.address ? (
                          <Link href={passageHref(p.address, { worldId, entityId })} className={s.link}>
                            {passageLabel(p.address, unit, true)}
                          </Link>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className={s.meta}>Only its first appearance, shown above.</p>
                )}
                {passages.length > PER_PART ? (
                  <Link href={mapHref(c.id)} className={s.link}>
                    All {passages.length + (passages.length < byColumn.get(c.id)!.length ? 1 : 0)} passages in {c.label}
                  </Link>
                ) : null}
              </section>
            );
          })}
      </main>
    </>
  );
}

function Names({ aliases, editing }: { aliases: { alias: string; ambiguous: boolean; mention_count: number }[]; editing: boolean }) {
  return (
    <ul className={s.names}>
      {aliases.map((a) => (
        <li key={a.alias}>
          <span>
            {a.alias}
            {a.ambiguous ? <StatusMark status="shared" /> : null}
          </span>
          <span className={s.rowEnd}>
            <span className={s.num}>{a.mention_count}</span>
            {editing ? (
              <button type="submit" name="intent" value={`alias.remove|${a.alias}`} formNoValidate className={s.textButton} aria-label={`Remove the name ${a.alias}`}>
                Remove
              </button>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
