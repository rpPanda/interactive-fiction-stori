import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireSuperadmin } from "@/src/auth/access";
import { Bench } from "./bench";
import s from "./bench.module.css";
import { blindScenes, latestRun } from "./runs";

export const metadata: Metadata = { title: "Prose bench" };

// The check runs before anything is sent, so anyone but the superadmin gets a real 404, and not even the masthead.
export const instant = false;

/** The house mark, drawn as in brand/. */
function HouseMark() {
  return (
    <svg viewBox="0 0 82 100" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M6,4h14v14h-14z M6,24h14v76h-14z M62,4h14v14h-14z M62,24h14v76h-14z M26,53.50h30v11h-30z M26,70.50h30v29.50h-30z" />
    </svg>
  );
}

export default async function BenchPage() {
  await connection();
  // The bench reads the owner's run files and names the writers behind each chapter: the owner's alone.
  await requireSuperadmin();
  return (
    <div className={s.room}>
      <header className={s.masthead}>
        <span className={s.house}>
          <HouseMark />
          Prose bench
        </span>
      </header>
      <Suspense fallback={<main id="main" className={s.page} aria-busy="true" />}>
        <LatestRun />
      </Suspense>
    </div>
  );
}

async function LatestRun() {
  const run = await latestRun();
  if (!run) {
    return (
      <main id="main" className={s.page}>
        <h1 className={s.title}>No bench run yet</h1>
        <p className={s.lede}>
          Run <code>npm run bench</code> to write every test scene with every candidate writer. The result is saved under{" "}
          <code>eval/prose-bench/runs/</code> and shows here.
        </p>
      </main>
    );
  }
  return (
    <Bench
      run={{ id: run.id, createdAt: run.createdAt, world: run.world, totalCostUsd: run.totalCostUsd, writerCount: run.writers.length }}
      scenes={blindScenes(run)}
    />
  );
}
