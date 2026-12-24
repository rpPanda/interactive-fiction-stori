import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { Masthead } from "@/components/Masthead";
import { authorizeAuthor, authorizeWork, authorizeWorld } from "@/src/auth/access";
import { namesPattern } from "@/src/viewer/highlight";
import { entityForms } from "@/src/viewer/map";
import { getDivisionBody, getDivisionHead, UUID, viewerDb } from "@/src/viewer/queries";
import { Prose } from "../../../worlds/prose";
import { Masthead as BuilderMasthead, Room } from "../../../worlds/room";
import s from "../../../worlds/viewer.module.css";
import { ScrollToHash } from "./scroll-to-hash";
import rd from "./division.module.css";

export const metadata: Metadata = { title: "Source text" };

// The frame depends on who opens the text, so the page settles that before any of it streams.
export const instant = false;

type Props = {
  params: Promise<{ slug: string; division: string }>;
  searchParams: Promise<{ world?: string; entity?: string }>;
};

export default async function DivisionPage(props: Props) {
  await connection();
  const builder = (await authorizeAuthor()).ok;
  return (
    <Suspense
      fallback={
        <Frame builder={builder}>
          <main id="main" className={`${s.page} ${s.sourcePage}`}>
            <p className={s.meta}>Opening the text…</p>
          </main>
        </Frame>
      }
    >
      <Division {...props} builder={builder} />
    </Suspense>
  );
}

async function Division({ params, searchParams, builder }: Props & { builder: boolean }) {
  await connection();
  const { slug, division: path } = await params;
  const query = await searchParams;
  const db = viewerDb();
  const head = await getDivisionHead(db, slug, decodeURIComponent(path));
  if (!head) notFound();
  // A public-domain book is for anyone. An uploaded manuscript is its owner's (or an admin's), and only where editing is on.
  // Nothing of the text is read until this has passed.
  if (head.rights_basis !== "public_domain_us" && !(await authorizeWork(head.work_id, "view", db)).ok) notFound();
  const { division, blocks, previous, next } = await getDivisionBody(db, head);

  // Arriving from a world, the reader marks that entity's names and links back to it.
  const worldId = query.world && UUID.test(query.world) ? query.world : null;
  const entityId = query.entity && UUID.test(query.entity) ? query.entity : null;
  // Marking a world's names is for those who may open that world; for anyone else the page is just the text.
  const viewed = worldId ? await authorizeWorld(worldId, "view", db) : null;
  const world = viewed?.ok ? viewed.row : null;
  const known = world && entityId ? await entityForms(db, world.id, entityId) : null;
  const names = known ? namesPattern(known.forms) : null;
  const keep = world && known ? `?world=${world.id}&entity=${known.entity.id}` : "";
  const link = (d: { address: string }) => `/works/${d.address.split("/")[0]}/${d.address.split("/")[1]}${keep}`;

  return (
    <Frame builder={builder} world={world ?? undefined}>
      <main id="main" className={`${s.page} ${s.sourcePage}`}>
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
            <Link href={link(previous)} className={`${s.link} ${rd.neighbour}`}>
              Previous: {previous.label}
            </Link>
          ) : (
            <span />
          )}
          {next ? (
            <Link href={link(next)} className={`${s.link} ${rd.neighbour}`}>
              Next: {next.label}
            </Link>
          ) : (
            <span />
          )}
        </nav>
        <ScrollToHash />
      </main>
    </Frame>
  );
}

/** A reader gets the reader's own frame. A builder keeps the builder room, with the world's links when the page opens from one. */
function Frame({ builder, world, children }: { builder: boolean; world?: { id: string; name: string }; children: ReactNode }) {
  if (!builder) {
    return (
      <>
        <Masthead />
        {children}
      </>
    );
  }
  return (
    <Room>
      <BuilderMasthead world={world} />
      {children}
    </Room>
  );
}
