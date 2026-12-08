import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import type { BenchRun } from "@/src/story/bench";
import { Bench, type BlindScene } from "./bench";
import s from "./bench.module.css";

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

const BENCH_DIR = path.join(process.cwd(), "eval/prose-bench/runs");

async function latestRun(): Promise<BenchRun | null> {
  const files = (await readdir(BENCH_DIR).catch(() => [] as string[])).filter((f) => f.endsWith(".json"));
  const runs = await Promise.all(files.map(async (f) => JSON.parse(await readFile(path.join(BENCH_DIR, f), "utf8")) as BenchRun));
  return runs.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

/** A small stable hash, so each scene's letters are shuffled the same way on every visit. */
function seed(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

function shuffled<T>(items: T[], key: string): T[] {
  const out = [...items];
  let x = seed(key) || 1;
  for (let i = out.length - 1; i > 0; i--) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    const j = (x >>> 0) % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

async function LatestRun() {
  await connection();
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
  const writerLabel = new Map(run.writers.map((w) => [w.id, w.label]));
  const scenes: BlindScene[] = run.scenes.map((scene) => ({
    ...scene,
    entries: shuffled(
      run.outputs.filter((o) => o.sceneId === scene.id),
      `${run.id}/${scene.id}`,
    ).map((o, i) => ({
      key: `${o.writerId}/${o.sample}`,
      letter: LETTERS[i],
      writerId: o.writerId,
      writer: writerLabel.get(o.writerId) ?? o.writerId,
      sample: o.sample,
      paragraphs: o.text ? o.text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean) : [],
      error: o.error,
      words: o.words,
      costUsd: o.costUsd,
      latencyMs: o.latencyMs,
      firstWordsMs: o.firstWordsMs,
      stockPhrases: o.stockPhrases,
    })),
  }));
  return (
    <Bench
      run={{ id: run.id, createdAt: run.createdAt, world: run.world, totalCostUsd: run.totalCostUsd, chapters: run.outputs.length }}
      writers={run.writers}
      scenes={scenes}
    />
  );
}
