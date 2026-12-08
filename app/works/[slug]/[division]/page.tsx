import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDivision, viewerDb } from "@/src/viewer/queries";
import { Prose } from "../../../worlds/prose";
import s from "../../../worlds/viewer.module.css";
import { ScrollToHash } from "./scroll-to-hash";

export const metadata: Metadata = { title: "Source text" };

type Props = { params: Promise<{ slug: string; division: string }> };

export default function DivisionPage({ params }: Props) {
  return (
    <main className={s.page}>
      <Suspense fallback={<p className={s.meta}>Loading text…</p>}>
        <Division params={params} />
      </Suspense>
    </main>
  );
}

async function Division({ params }: Props) {
  await connection();
  const { slug, division: path } = await params;
  const found = await getDivision(viewerDb(), slug, decodeURIComponent(path));
  if (!found) notFound();
  const { division, blocks, previous, next } = found;
  const link = (d: { address: string; label: string }) => `/works/${d.address.split("/")[0]}/${d.address.split("/")[1]}`;

  return (
    <>
      <nav className={s.crumbs} aria-label="Breadcrumb">
        <Link href="/worlds">Worlds</Link>
        <span aria-hidden="true">/</span>
        <span>{division.work_title}</span>
        <span aria-hidden="true">/</span>
        <span>{division.label}</span>
      </nav>
      <article className={s.reader}>
        {blocks.map((b) => {
          if (b.kind === "heading") return <p key={b.id} className={s.heading}>{b.text}</p>;
          if (b.kind === "caption") return <p key={b.id} className={s.caption}>[Illustration: {b.text}]</p>;
          const own = b.division_id === division.id;
          const anchor = own && b.address ? b.address.split("/").at(-1) : undefined;
          return (
            <p key={b.id} id={anchor}>
              <Prose text={b.text} />
            </p>
          );
        })}
      </article>
      <nav className={s.pager} aria-label="Divisions">
        {previous ? <Link href={link(previous)}>← {previous.label}</Link> : <span />}
        {next ? <Link href={link(next)}>{next.label} →</Link> : <span />}
      </nav>
      <ScrollToHash />
    </>
  );
}
