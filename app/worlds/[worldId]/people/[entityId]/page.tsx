import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { getEntityPresence, unitWord } from "@/src/viewer/map";
import { checkedEntities, getSheet, mainPeople, sheetLines } from "@/src/viewer/people";
import { getEntity, listNames, UUID, viewerDb } from "@/src/viewer/queries";
import { getCharacterRelationships, standingList, type Standings } from "@/src/viewer/relationships";
import { standingWords } from "@/src/world/describe";
import { editingEnabled } from "@/src/world/edits";
import { AskBar } from "../../../ask";
import { LastEdit } from "../../../last-edit";
import { Masthead } from "../../../room";
import { Confirm, Gone, Names, RareFixes, SheetLines, Strip } from "../entity-page";
import p from "../people.module.css";

export const metadata: Metadata = { title: "A person" };

type Props = { params: Promise<{ worldId: string; entityId: string }>; searchParams: Promise<{ edited?: string }> };

export default function PersonPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={p.page} />
        </>
      }
    >
      <Person {...props} />
    </Suspense>
  );
}

const STANDING_ROWS = 7;

async function Person({ params, searchParams }: Props) {
  await connection();
  const { worldId, entityId } = await params;
  if (!UUID.test(worldId) || !UUID.test(entityId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  const found = await getEntity(db, worldId, entityId);
  if (!found) notFound();
  const { entity, aliases, merged } = found;
  const base = `/worlds/${worldId}`;
  if (entity.kind !== "character") redirect(entity.kind === "place" ? `${base}/places/${entityId}` : `${base}/entities/${entityId}`);

  const active = entity.status === "active";
  const editing = editingEnabled() && active;
  const here = `${base}/people/${entityId}`;
  const [{ columns, cells }, { sheet, texts }, checkedSet, main, relationships, sameKind, derived] = await Promise.all([
    getEntityPresence(db, worldId, entityId),
    getSheet(db, worldId, entityId),
    checkedEntities(db, worldId),
    mainPeople(db, worldId),
    getCharacterRelationships(db, worldId, entityId),
    editing ? listNames(db, worldId, "character").then((names) => names.filter((n) => n !== entity.name)) : [],
    db.selectFrom("world_derived").select("personas").where("world_id", "=", worldId).executeTakeFirst(),
  ]);
  const personas = (derived?.personas ?? {}) as Record<string, string>;
  const wearer = personas[entityId] ? await db.selectFrom("entity").select("name").where("world_id", "=", worldId).where("id", "=", personas[entityId]).executeTakeFirst() : undefined;
  const unit = unitWord(columns.map((c) => c.label));
  const checked = checkedSet.has(entityId);
  const isMain = main.some((m) => m.id === entityId);
  const words = (now: Standings) => standingWords(standingList(now)) || "shows nothing yet";
  const named = [...cells.values()].filter(Boolean).length;
  const ids = { worldId, entityId };

  return (
    <>
      <Masthead world={world} current="people" />
      {editing ? <AskBar worldId={worldId} entity={{ id: entityId, name: entity.name }} author /> : null}
      <main id="main" className={p.page}>
        {editingEnabled() ? <LastEdit worldId={worldId} seq={(await searchParams).edited} /> : null}
        <div className={p.head}>
          <p className={p.crumb}>
            <Link href={`${base}/people`}>People</Link>
            {isMain ? ` · one of ${main.length} main people` : ""}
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
            intoHref={merged ? `${base}/people/${merged.id}` : base}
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
              checked={checked}
              editing={editing}
              back={here}
              what={`Read this page as a stranger would. Stories written in your world take ${entity.name} from here: who they are, how they speak, what they want.`}
            />

            <div className={p.body}>
              <div className={p.main}>
                <SheetLines worldId={worldId} entityId={entityId} name={entity.name} kind="character" unit={unit} editing={editing} lines={sheetLines("character")} sheet={sheet} texts={texts} />
                <p>
                  <Link href={`${base}/entities/${entityId}`} className={p.link}>
                    Every fact, moment and passage we hold about {entity.name}
                  </Link>
                </p>
              </div>

              <aside className={p.side}>
                <section className={p.sideSection} aria-labelledby="stand">
                  <h2 id="stand" className={p.heading}>
                    How they stand with others
                  </h2>
                  <p className={p.meta}>By the end of the book, from the moments it shows.</p>
                  {relationships.length ? (
                    <ul className={p.stand}>
                      {relationships.slice(0, STANDING_ROWS).map((r) => (
                        <li key={r.id}>
                          <Link href={`${base}/people/${r.id}`}>{r.name}</Link>
                          <span>{words(r.mine)}</span>
                          <small>
                            {r.count} {r.count === 1 ? "moment" : "moments"}
                          </small>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className={p.meta}>The book shows no moment between {entity.name} and anyone.</p>
                  )}
                  {relationships.length > STANDING_ROWS ? (
                    <Link href={`${base}/entities/${entityId}#relationships`} className={p.link}>
                      Everyone they meet, {relationships.length}
                    </Link>
                  ) : null}
                </section>

                <section className={p.sideSection} aria-labelledby="names">
                  <h2 id="names" className={p.heading}>
                    Names they go by
                  </h2>
                  <Names ids={ids} aliases={aliases} editing={editing} noun="person" />
                </section>

                {editing ? (
                  <section className={p.sideSection} aria-labelledby="rare">
                    <h2 id="rare" className={p.heading}>
                      If we’ve got who they are wrong
                    </h2>
                    <RareFixes ids={ids} back={here} kind="character" noun="person" aliases={aliases} sameKind={sameKind} wornBy={wearer?.name} />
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
