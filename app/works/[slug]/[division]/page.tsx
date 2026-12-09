import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { sourceServable } from "@/src/viewer/author";
import { namesPattern } from "@/src/viewer/highlight";
import { entityForms } from "@/src/viewer/map";
import { getDivision, getWorld, UUID, viewerDb } from "@/src/viewer/queries";
import { editingEnabled } from "@/src/world/edits";
import { Prose } from "../../../worlds/prose";
import { Masthead } from "../../../worlds/room";
import s from "../../../worlds/viewer.module.css";
import { ScrollToHash } from "./scroll-to-hash";

export const metadata: Metadata = { title: "Source text" };

type Props = {
  params: Promise<{ slug: string; division: string }>;
  searchParams: Promise<{ world?: string; entity?: string }>;
};

export default function DivisionPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main className={s.page}>
            <p className={s.meta}>Opening the text…</p>
          </main>
        </>
      }
    >
      <Division {...props} />
    </Suspense>
  );
}

async function Division({ params, searchParams }: Props) {
  await connection();
  const { slug, division: path } = await params;
  const query = await searchParams;
  const db = viewerDb();
  const found = await getDivision(db, slug, decodeURIComponent(path));
  // An uploaded manuscript is the author's, shown only where editing is on.
  if (!found || !sourceServable(found.division.rights_basis, editingEnabled())) notFound();
  const { division, blocks, previous, next } = found;

  // Arriving from a world, the reader marks that entity's names and links back to it.
  const worldId = query.world && UUID.test(query.world) ? query.world : null;
  const entityId = query.entity && UUID.test(query.entity) ? query.entity : null;
  const world = worldId ? await getWorld(db, worldId) : null;
  const known = world && entityId ? await entityForms(db, world.id, entityId) : null;
  const names = known ? namesPattern(known.forms) : null;
  const keep = world && known ? `?world=${world.id}&entity=${known.entity.id}` : "";
  const link = (d: { address: string }) => `/works/${d.address.split("/")[0]}/${d.address.split("/")[1]}${keep}`;

  return (
    <>
      <Masthead world={world ?? undefined} />
      <main className={s.page}>
        <div>
          <h1 className={s.title}>{division.label}</h1>
          <p className={s.meta}>{division.work_title}</p>
          {known && world ? (
            <p className={s.lede}>
              Names of{" "}
              <Link href={`/worlds/${world.id}/entities/${known.entity.id}`} className={s.link}>
                {known.entity.name}
              </Link>{" "}
              are underlined.
            </p>
          ) : null}
        </div>
        <article className={s.reader}>
          {blocks.map((b) => {
            if (b.kind === "heading") {
              return b.text === division.label ? null : (
                <p key={b.id} className={s.headingLine}>
                  {b.text}
                </p>
              );
            }
            if (b.kind === "caption") {
              return (
                <p key={b.id} className={s.caption}>
                  Illustration: {b.text}
                </p>
              );
            }
            const own = b.division_id === division.id;
            const anchor = own && b.address ? b.address.split("/").at(-1) : undefined;
            return (
              <p key={b.id} id={anchor}>
                <Prose text={b.text} names={names} />
              </p>
            );
          })}
        </article>
        <nav className={s.pager} aria-label="Neighbouring parts">
          {previous ? (
            <Link href={link(previous)} className={s.link}>
              Previous: {previous.label}
            </Link>
          ) : (
            <span />
          )}
          {next ? (
            <Link href={link(next)} className={s.link}>
              Next: {next.label}
            </Link>
          ) : (
            <span />
          )}
        </nav>
        <ScrollToHash />
      </main>
    </>
  );
}
