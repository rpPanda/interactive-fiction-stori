import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { listWorlds, viewerDb } from "@/src/viewer/queries";
import s from "./viewer.module.css";

export const metadata: Metadata = { title: "Worlds" };

export default function WorldsPage() {
  return (
    <main className={s.page}>
      <h1 className={s.title}>Worlds</h1>
      <Suspense fallback={<p className={s.meta}>Loading worlds…</p>}>
        <WorldList />
      </Suspense>
    </main>
  );
}

async function WorldList() {
  await connection();
  const worlds = await listWorlds(viewerDb());
  if (!worlds.length) return <p>No worlds yet. Ingest a book and run the survey to build one.</p>;
  return (
    <div className={s.tableWrap}>
      <table className={s.table}>
        <thead>
          <tr>
            <th scope="col">World</th>
            <th scope="col">Books</th>
            <th scope="col" className={s.num}>Entities</th>
            <th scope="col" className={s.num}>Operations</th>
            <th scope="col">Built</th>
          </tr>
        </thead>
        <tbody>
          {worlds.map((w) => (
            <tr key={w.id}>
              <td>
                <Link href={`/worlds/${w.id}`}>{w.name}</Link>
              </td>
              <td>{w.works}</td>
              <td className={s.num}>{w.entities}</td>
              <td className={s.num}>{w.seq ?? 0}</td>
              <td>{w.created_at.toISOString().slice(0, 16).replace("T", " ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
