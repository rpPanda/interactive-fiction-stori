import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { getEntityPresence, passageLabel, unitWord } from "@/src/viewer/map";
import { checkedEntities, getSheet, sheetLines } from "@/src/viewer/people";
import { getFoundThere, numberRanges, ownersOf, placeLinks, placePairs } from "@/src/viewer/places";
import { getEntity, listEntities, listNames, passageHref, UUID, viewerDb } from "@/src/viewer/queries";
import { editingEnabled } from "@/src/world/edits";
import { AskBar } from "../../../ask";
import { ActionForm } from "../../../edit-form";
import { LastEdit } from "../../../last-edit";
import { Masthead } from "../../../room";
import s from "../../../viewer.module.css";
import { Confirm, Gone, Names, RareFixes, SheetLines, Strip } from "../../people/entity-page";
import p from "../../people/people.module.css";

export const metadata: Metadata = { title: "A place" };

type Props = { params: Promise<{ worldId: string; entityId: string }>; searchParams: Promise<{ edited?: string }> };

export default function PlacePage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={p.page} />
        </>
      }
    >
      <Place {...props} />
    </Suspense>
  );
}

const FOUND_ROWS = 12;
const OTHERS = 10;

async function Place({ params, searchParams }: Props) {
  await connection();
  const { worldId, entityId } = await params;
  if (!UUID.test(worldId) || !UUID.test(entityId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  const found = await getEntity(db, worldId, entityId);
  if (!found) notFound();
  const { entity, aliases, merged } = found;
  const base = `/worlds/${worldId}`;
  if (entity.kind !== "place") redirect(entity.kind === "character" ? `${base}/people/${entityId}` : `${base}/entities/${entityId}`);

  const active = entity.status === "active";
  const editing = editingEnabled() && active;
  const here = `${base}/places/${entityId}`;
  const [{ columns, cells }, { sheet, texts }, checkedSet, there, all, pairs, sameKind] = await Promise.all([
    getEntityPresence(db, worldId, entityId),
    getSheet(db, worldId, entityId),
    checkedEntities(db, worldId),
    getFoundThere(db, worldId, entityId),
    listEntities(db, worldId).then((list) => list.filter((e) => e.kind === "place")),
    placePairs(db, worldId),
    editing ? listNames(db, worldId, "place").then((names) => names.filter((n) => n !== entity.name)) : [],
  ]);
  const unit = unitWord(columns.map((c) => c.label));
  const owners = ownersOf(entityId, there.facts);
  const ownerPassages = owners.flatMap((o) => o.passages).slice(0, 2);
  const ownerTexts = ownerPassages.length ? await db.selectFrom("block").select(["address", "text"]).where("address", "in", ownerPassages).execute() : [];
  for (const b of ownerTexts) texts.set(b.address!, b.text);
  const links = placeLinks(entityId, there.facts);
  const mine = pairs.filter((x) => x.a.id === entityId || x.b.id === entityId);
  const named = [...cells.values()].filter(Boolean).length;
  const beside = all.slice(0, OTHERS);
  const self = all.find((e) => e.id === entityId);
  if (self && !beside.includes(self)) beside.push(self);
  const firsts = Object.fromEntries(all.filter((e) => mine.some((x) => x.a.id === e.id || x.b.id === e.id)).map((e) => [e.id, e.first_address]));
  const firstTexts = new Map(
    Object.values(firsts).some(Boolean)
      ? (await db.selectFrom("block").select(["address", "text"]).where("address", "in", Object.values(firsts).filter((a): a is string => !!a)).execute()).map((b) => [b.address!, b.text])
      : [],
  );
  const chapters = (parts: number[]) => {
    const numbers = parts.map((i) => there.columns[i]?.index).filter((n): n is number => n !== undefined);
    return numbers.length ? `${unit}${new Set(numbers).size === 1 ? "" : "s"} ${numberRanges(numbers)}` : "";
  };
  const ids = { worldId, entityId };

  return (
    <>
      <Masthead world={world} current="places" />
      {editing ? <AskBar worldId={worldId} entity={{ id: entityId, name: entity.name }} author /> : null}
      <main id="main" className={p.page}>
        {editingEnabled() ? <LastEdit worldId={worldId} seq={(await searchParams).edited} /> : null}
        <div className={p.head}>
          <p className={p.crumb}>
            <Link href={`${base}/places`}>Places</Link> · one of {all.length} places
          </p>
          <h1 className={p.title}>{entity.name}</h1>
          <p className={p.meta}>
            Named {entity.mention_count} {entity.mention_count === 1 ? "time" : "times"}, in {named === columns.length ? `all ${columns.length}` : `${named} of ${columns.length}`} {unit}s
          </p>
        </div>

        {!active ? (
          <Gone
            worldId={worldId}
            entityId={entityId}
            name={entity.name}
            status={entity.status}
            into={merged ?? null}
            intoHref={merged ? `${base}/places/${merged.id}` : base}
            editing={editingEnabled()}
            back={here}
          />
        ) : (
          <>
            <Strip name={entity.name} columns={columns} cells={cells} unit={unit} />

            <Confirm
              worldId={worldId}
              entityId={entityId}
              name={entity.name}
              checked={checkedSet.has(entityId)}
              editing={editing}
              back={here}
              what={`Stories set here take the place from this page: what it looks like, how it feels to arrive, who a reader might find at home.`}
            />

            <div className={p.body}>
              <div className={p.main}>
                <SheetLines
                  worldId={worldId}
                  entityId={entityId}
                  name={entity.name}
                  kind="place"
                  unit={unit}
                  editing={editing}
                  lines={sheetLines("place")}
                  sheet={sheet}
                  texts={texts}
                  after={
                    owners.length
                      ? {
                          summary: {
                            key: "belongs",
                            label: "Who it belongs to",
                            passages: ownerPassages,
                            text: owners.map((o, i) => (
                              <span key={o.id}>
                                {i ? (i === owners.length - 1 ? " and " : ", ") : ""}
                                <Link href={`${base}/people/${o.id}`} className={p.link}>
                                  {o.name}
                                </Link>
                              </span>
                            )),
                          },
                        }
                      : undefined
                  }
                />

                {mine.map(({ a, b, why }) => (
                  <section key={`${a.id}.${b.id}`} className={p.same} aria-label={`${a.name} and ${b.name} may be one place`}>
                    <h2 className={p.heading}>Two entries that may be one place</h2>
                    <p>
                      {why} We keep these apart. If they are the same place, join them: the names stay, and everything said about either moves to one place.
                    </p>
                    <div className={p.pair}>
                      {[a, b].map((x) => {
                        const address = firsts[x.id];
                        const text = address ? firstTexts.get(address) : undefined;
                        return (
                          <div key={x.id}>
                            <h3>
                              <Link href={`${base}/places/${x.id}`} className={p.link}>
                                {x.name}
                              </Link>
                              <span>named {x.mentions} {x.mentions === 1 ? "time" : "times"}</span>
                            </h3>
                            {text && address ? (
                              <div className={p.cite}>
                                <blockquote>{text.length > 240 ? `${text.slice(0, 240).replace(/\s+\S*$/, "")} …` : text}</blockquote>
                                <Link href={passageHref(address)}>{passageLabel(address, unit, false)}</Link>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                    {editing ? (
                      <ActionForm fields={{ worldId, entityId: b.id, intoId: a.id, back: `${base}/places/${a.id}` }} intent="merge">
                        <button type="submit" name="intent" value="merge" className={s.textButton}>
                          Join them as {a.name}
                        </button>
                      </ActionForm>
                    ) : null}
                  </section>
                ))}

                <p>
                  <Link href={`${base}/entities/${entityId}`} className={p.link}>
                    Every fact and passage we hold about {entity.name}
                  </Link>
                </p>
              </div>

              <aside className={p.side}>
                <section className={p.sideSection} aria-labelledby="met">
                  <h2 id="met" className={p.heading}>
                    Who is found there
                  </h2>
                  {there.found.length ? (
                    <>
                      <p className={p.meta}>From what the book says happens at {entity.name}, in order of the book.</p>
                      <ul className={p.rows}>
                        {there.found.slice(0, FOUND_ROWS).map((f) => (
                          <li key={f.id}>
                            <Link href={`${base}/people/${f.id}`}>{f.name}</Link>
                            <span>{f.roles.join(", ")}</span>
                            <small>{chapters(f.parts)}</small>
                          </li>
                        ))}
                      </ul>
                      {there.found.length > FOUND_ROWS ? <p className={p.meta}>and {there.found.length - FOUND_ROWS} more</p> : null}
                    </>
                  ) : (
                    <p className={p.meta}>The book doesn’t say who is found at {entity.name}.</p>
                  )}
                </section>

                <section className={p.sideSection} aria-labelledby="part">
                  <h2 id="part" className={p.heading}>
                    Where it sits
                  </h2>
                  {links.within.length || links.parts.length ? (
                    <ul className={p.sits}>
                      {links.within.map((l) => (
                        <li key={`in${l.id}`}>
                          <span>
                            {entity.name} is part of{" "}
                            <Link href={`${base}/places/${l.id}`} className={p.link}>
                              {l.name}
                            </Link>
                          </span>
                          {chapters([l.from]) ? <small>from {chapters([l.from])}</small> : null}
                        </li>
                      ))}
                      {links.parts.map((l) => (
                        <li key={`of${l.id}`}>
                          <span>
                            <Link href={`${base}/places/${l.id}`} className={p.link}>
                              {l.name}
                            </Link>{" "}
                            is part of {entity.name}
                          </span>
                          {chapters([l.from]) ? <small>from {chapters([l.from])}</small> : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className={p.meta}>No larger place or smaller one is linked to {entity.name}, so a story can’t rely on where it lies.</p>
                  )}
                </section>

                <section className={p.sideSection} aria-labelledby="names">
                  <h2 id="names" className={p.heading}>
                    Names it goes by
                  </h2>
                  <Names ids={ids} aliases={aliases} editing={editing} noun="place" />
                </section>

                <section className={p.sideSection} aria-labelledby="others">
                  <h2 id="others" className={p.heading}>
                    Other places
                  </h2>
                  <p className={p.meta}>The most named, of {all.length}.</p>
                  <ol className={p.others}>
                    {beside.map((e) => (
                      <li key={e.id} aria-current={e.id === entityId ? "true" : undefined}>
                        <Link href={`${base}/places/${e.id}`} aria-current={e.id === entityId ? "page" : undefined}>
                          {e.name}
                        </Link>
                        <span>{e.mention_count}</span>
                      </li>
                    ))}
                  </ol>
                  <Link href={`${base}/places`} className={p.link}>
                    All {all.length} places
                  </Link>
                </section>

                {editing ? (
                  <section className={p.sideSection} aria-labelledby="rare">
                    <h2 id="rare" className={p.heading}>
                      If we’ve got this place wrong
                    </h2>
                    <RareFixes ids={ids} back={here} kind="place" noun="place" aliases={aliases} sameKind={sameKind} />
                  </section>
                ) : null}
              </aside>
            </div>
          </>
        )}
      </main>
    </>
  );
}
