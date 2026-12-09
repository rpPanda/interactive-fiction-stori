import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireSuperadmin } from "@/src/auth/access";
import { Bench } from "./bench";
import s from "./bench.module.css";
import { blindScenes, latestRun } from "./runs";

export const metadata: Metadata = { title: "Prose bench" };

/** The house mark, drawn as in brand/. */
function HouseMark() {
  return (
    <svg viewBox="0 0 60 100" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M30,0h16v40h-16V16L14,27V11zM4,45h52v10h-52zM30,60h16v40h-16V76L14,87V71z" />
    </svg>
  );
}

export default function BenchPage() {
  return (
    <div className={s.room}>
      <header className={s.masthead}>
        <span className={s.house}>
          <HouseMark />
          Prose bench
        </span>
      </header>
      <Suspense fallback={<main className={s.page} aria-busy="true" />}>
        <LatestRun />
      </Suspense>
    </div>
  );
}

async function LatestRun() {
  await connection();
  // The bench reads the owner's run files and names the writers behind each chapter: the owner's alone.
  await requireSuperadmin();
  const run = await latestRun();
  if (!run) {
    return (
      <main className={s.page}>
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
