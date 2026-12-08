// Server only: loads bench runs and splits each into what the blind page may see and what Reveal returns.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { BenchRun } from "@/src/story/bench";
import { typeset } from "@/src/story/telling/typeset";
import type { BlindScene, Revealed } from "./types";

const RUNS_DIR = path.join(process.cwd(), "eval/prose-bench/runs");

/** Complete runs only, newest first: a run still being written would reshuffle its letters under the owner's marks. */
async function loadRuns(): Promise<BenchRun[]> {
  const files = (await readdir(RUNS_DIR).catch(() => [] as string[])).filter((f) => f.endsWith(".json"));
  const runs = await Promise.all(
    files.map(async (f) => {
      try {
        return JSON.parse(await readFile(path.join(RUNS_DIR, f), "utf8")) as BenchRun;
      } catch {
        return null;
      }
    }),
  );
  return runs.filter((r): r is BenchRun => r?.complete === true).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function latestRun(): Promise<BenchRun | null> {
  return (await loadRuns())[0] ?? null;
}

export async function findRun(id: string): Promise<BenchRun | null> {
  return (await loadRuns()).find((r) => r.id === id) ?? null;
}

/** A small stable hash, so each scene's letters are shuffled the same way on every visit. */
function seed(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Each scene's outputs in a shuffled order, lettered A, B, C… */
function lettered(run: BenchRun, sceneId: string) {
  const out = run.outputs.filter((o) => o.sceneId === sceneId);
  let x = seed(`${run.id}/${sceneId}`) || 1;
  for (let i = out.length - 1; i > 0; i--) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    const j = (x >>> 0) % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.map((o, i) => ({ id: `${sceneId}/${LETTERS[i]}`, letter: LETTERS[i], output: o }));
}

/** The scenes as the blind page shows them: the prose, and nothing that tells one writer from another. */
export function blindScenes(run: BenchRun): BlindScene[] {
  return run.scenes.map((scene) => ({
    ...scene,
    entries: lettered(run, scene.id).map(({ id, letter, output }) => ({
      id,
      letter,
      paragraphs: output.text ? typeset(output.text).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean) : [],
      failed: output.text === null,
    })),
  }));
}

/** Who wrote each lettered chapter, with its cost and timings. Sent only when the owner asks to reveal. */
export function revealed(run: BenchRun): Revealed {
  const label = new Map(run.writers.map((w) => [w.id, w.label]));
  const entries: Revealed["entries"] = {};
  for (const scene of run.scenes) {
    for (const { id, output: o } of lettered(run, scene.id)) {
      entries[id] = {
        writerId: o.writerId,
        writer: label.get(o.writerId) ?? o.writerId,
        sample: o.sample,
        error: o.error,
        words: o.words,
        costUsd: o.costUsd,
        latencyMs: o.latencyMs,
        firstWordsMs: o.firstWordsMs,
        stockPhrases: o.stockPhrases,
        targetWords: scene.brief.targetWords,
      };
    }
  }
  return { writers: run.writers, entries };
}
