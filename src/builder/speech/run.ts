import type { Db } from "@/src/db";
import { pool } from "@/src/builder/extract/common";
import { loadParagraphs, type BookParagraph } from "@/src/builder/material/cite";
import { BuildHalt } from "@/src/llm/budget";
import { safeMessage } from "@/src/llm/redact";
import { currentState } from "@/src/world/edits";
import { appendInTransaction, loadOperations } from "@/src/world/log";
import { projectInTransaction } from "@/src/world/projection";
import { replay } from "@/src/world/reducer";
import { isCheckedSpeechSample, MAX_SPEECH_SAMPLE_WORDS, SPEECH_SAMPLES_SHEET_TEXT } from "@/src/story/speech-samples";
import { runStage, type StageLimits, type StageOptions } from "@/src/builder/material/stage";
import { speechSamplesPrompt } from "./prompt";

export const SPEECH_STAGE = "speech";
export const DEFAULT_SPEECH_BUDGET_USD = 0.5;
export const SPEECH_LIMITS: StageLimits = {
  deadlineMs: 4 * 60_000,
  budgetUsd: DEFAULT_SPEECH_BUDGET_USD,
  maxInputTokens: 20_000,
  maxOutputTokens: 1_800,
};

const MAX_WINDOWS = 48;
const MAX_WINDOW_WORDS = 800;
const MAX_WINDOW_PARAGRAPHS = 16;
const MAX_CAST = 32;
const SOLUTION_BUFFER = 0.2;

interface Window {
  start: number;
  end: number;
}

interface SpeechWorkReport {
  windows: number;
  failedWindows: string[];
  checked: number;
  written: number;
  rejected: number;
  stateHash: string | null;
}

interface SpeechRunReport extends SpeechWorkReport {
  calls: number;
  costUsd: number;
  stoppedBy: "deadline" | "budget" | null;
  wallSeconds: number;
}

interface Prepared {
  paragraphs: BookParagraph[];
  windows: Window[];
  characters: { id: string; name: string; aliases: string[] }[];
  mentions: Map<string, Set<string>>;
  workTitle: string;
}

const wordCount = (text: string) => (text.trim() ? text.trim().split(/\s+/u).length : 0);
const promptText = (text: string) => {
  if (wordCount(text) <= MAX_SPEECH_SAMPLE_WORDS) return text;
  return `${text.trim().split(/\s+/u).slice(0, 100).join(" ")} …`;
};

function sampleableEnd(paragraphs: BookParagraph[]): number {
  const limit = paragraphs.reduce((sum, paragraph) => sum + wordCount(paragraph.text), 0) * (1 - SOLUTION_BUFFER);
  let words = 0;
  let end = 0;
  for (const [index, paragraph] of paragraphs.entries()) {
    const next = wordCount(paragraph.text);
    if (words + next > limit) break;
    words += next;
    end = index + 1;
  }
  return end;
}

function paragraphWindows(paragraphs: BookParagraph[]): Window[] {
  const windows: Window[] = [];
  let start = 0;
  let words = 0;
  for (let i = 0; i < paragraphs.length; i++) {
    const next = Math.min(wordCount(paragraphs[i].text), MAX_SPEECH_SAMPLE_WORDS);
    if (i > start && (words + next > MAX_WINDOW_WORDS || i - start >= MAX_WINDOW_PARAGRAPHS)) {
      windows.push({ start, end: i });
      start = i;
      words = 0;
    }
    words += next;
  }
  if (start < paragraphs.length) windows.push({ start, end: paragraphs.length });
  if (windows.length <= MAX_WINDOWS) return windows;
  return Array.from({ length: MAX_WINDOWS }, (_, i) => windows[Math.round((i * (windows.length - 1)) / (MAX_WINDOWS - 1))]);
}

function sampleableWindows(paragraphs: BookParagraph[], windows: Window[], bookLimit: number) {
  return windows.flatMap((window, windowIndex) =>
    paragraphs.slice(window.start, Math.min(window.end, bookLimit)).some((paragraph) => isCheckedSpeechSample(paragraph.text))
      ? [{ ...window, windowIndex }]
      : [],
  );
}

async function prepare(db: Db, worldId: string): Promise<Prepared> {
  const [state, paragraphs, mentionRows, works] = await Promise.all([
    currentState(db, worldId),
    loadParagraphs(db, worldId),
    db
      .selectFrom("entity_mention")
      .innerJoin("block", "block.id", "entity_mention.block_id")
      .select(["entity_mention.entity_id", "block.address"])
      .where("entity_mention.world_id", "=", worldId)
      .execute(),
    db
      .selectFrom("world_source")
      .innerJoin("work", "work.id", "world_source.work_id")
      .select("work.title")
      .where("world_source.world_id", "=", worldId)
      .orderBy("world_source.in_world_order")
      .execute(),
  ]);
  const mentions = new Map<string, Set<string>>();
  for (const row of mentionRows) {
    if (!row.address) continue;
    const ids = mentions.get(row.address) ?? new Set<string>();
    ids.add(row.entity_id);
    mentions.set(row.address, ids);
  }
  const characters = Object.values(state.entities)
    .filter((e) => e.kind === "character" && e.status === "active")
    .map((e) => ({ id: e.id, name: e.name, aliases: e.aliases.slice(0, 4) }));
  return { paragraphs, windows: paragraphWindows(paragraphs), characters, mentions, workTitle: works.map((work) => work.title).join(", ") };
}

export async function speechBackfillPlan(db: Db, worldId: string) {
  const prepared = await prepare(db, worldId);
  const bookLimit = sampleableEnd(prepared.paragraphs);
  const windows = sampleableWindows(prepared.paragraphs, prepared.windows, bookLimit);
  const sampleableParagraphs = prepared.paragraphs
    .slice(0, bookLimit)
    .filter((p) => isCheckedSpeechSample(p.text)).length;
  return {
    worldId,
    paragraphs: prepared.paragraphs.length,
    characters: prepared.characters.length,
    windows: prepared.characters.length ? windows.length : 0,
    sampleableParagraphs,
  };
}

function varied(samples: { address: string; index: number }[]) {
  const unique = [...new Map(samples.map((sample) => [sample.address, sample])).values()].sort((a, b) => a.index - b.index);
  if (unique.length <= 3) return unique;
  return [unique[0], unique[Math.floor((unique.length - 1) / 2)], unique[unique.length - 1]];
}

async function storeSamples(db: Db, worldId: string, samples: Map<string, string[]>) {
  return db.transaction().execute(async (trx) => {
    await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
    const operations = await loadOperations(trx, worldId);
    const state = replay(operations);
    const bodies = Object.values(state.entities).flatMap((entity) => {
      const passages = samples.get(entity.id);
      if (entity.kind !== "character" || entity.status !== "active" || state.sheets[entity.id]?.samples || !passages?.length) return [];
      return [{ kind: "sheet.set" as const, entityId: entity.id, field: "samples", text: SPEECH_SAMPLES_SHEET_TEXT, passages }];
    });
    const result = await appendInTransaction(
      trx,
      worldId,
      bodies.map((body) => ({ body, layer: "extracted" as const, actor: SPEECH_STAGE })),
    );
    const hash = result.applied.length ? (await projectInTransaction(trx, worldId)).hash : null;
    return { changed: result.applied.length > 0, written: result.applied.length, rejected: result.rejected.length, hash };
  });
}

async function completedSpeechRun(db: Db, worldId: string): Promise<{ runId: string; report: SpeechRunReport } | null> {
  const run = await db
    .selectFrom("builder_run")
    .select(["id", "report"])
    .where("world_id", "=", worldId)
    .where("stage", "=", SPEECH_STAGE)
    .where("report", "is not", null)
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  if (!run?.report) return null;

  let value: unknown;
  try {
    value = typeof run.report === "string" ? JSON.parse(run.report) : run.report;
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const report = value as Partial<SpeechRunReport>;
  if (!Array.isArray(report.failedWindows) || report.failedWindows.length || report.rejected || report.stoppedBy !== null) return null;
  return { runId: run.id, report: report as SpeechRunReport };
}

export async function draftSpeechSamples(db: Db, options: StageOptions): Promise<{ runId: string; report: SpeechRunReport }> {
  const completed = await completedSpeechRun(db, options.worldId);
  if (completed) return completed;

  return runStage<SpeechWorkReport>(
    db,
    SPEECH_STAGE,
    options,
    SPEECH_LIMITS,
    [speechSamplesPrompt],
    async (ctx) => {
      const prepared = await prepare(db, options.worldId);
      const byAddress = new Map(prepared.paragraphs.map((p, index) => [p.address, { ...p, index }]));
      const failures: string[] = [];
      const candidates: { speakerId: string; address: string; index: number }[] = [];
      const bookLimit = sampleableEnd(prepared.paragraphs);
      const windows = prepared.characters.length ? sampleableWindows(prepared.paragraphs, prepared.windows, bookLimit) : [];

      const results = await pool(windows, 6, async ({ start, end, windowIndex }) => {
        const first = Math.max(0, start - 1);
        const after = Math.min(prepared.paragraphs.length, end + 1);
        const addresses = prepared.paragraphs.slice(first, after).map((p) => p.address);
        const localIds = new Set(addresses.flatMap((address) => [...(prepared.mentions.get(address) ?? [])]));
        const ranked = [...prepared.characters].sort((a, b) => Number(localIds.has(b.id)) - Number(localIds.has(a.id)) || a.name.localeCompare(b.name));
        const characters = ranked.slice(0, MAX_CAST);
        if (!characters.length) return { candidates: [], failure: null };

        const paragraphs = prepared.paragraphs.slice(first, after).map((paragraph, offset) => {
          const index = first + offset;
          const core = index >= start && index < end;
          const sampleable =
            core &&
            index < bookLimit &&
            isCheckedSpeechSample(paragraph.text);
          return { address: paragraph.address, sampleable, text: promptText(paragraph.text) };
        });
        try {
          const result = await ctx.call(
            speechSamplesPrompt,
            {
              workTitle: prepared.workTitle,
              windowIndex,
              windowCount: prepared.windows.length,
              characters,
              paragraphs,
            },
            `window:${windowIndex}`,
          );
          if (!result.ok) return { candidates: [], failure: `speech window ${windowIndex + 1}: ${safeMessage(result.error)}` };
          const allowedAddresses = new Set(paragraphs.filter((p) => p.sampleable).map((p) => p.address));
          const allowedSpeakers = new Set(characters.map((character) => character.id));
          const found: { speakerId: string; address: string; index: number }[] = [];
          for (const sample of result.output.samples) {
            const paragraph = byAddress.get(sample.address);
            if (
              !paragraph ||
              !allowedAddresses.has(sample.address) ||
              !allowedSpeakers.has(sample.speakerId) ||
              sample.paragraph !== paragraph.text ||
              !isCheckedSpeechSample(paragraph.text)
            ) {
              continue;
            }
            found.push({ speakerId: sample.speakerId, address: sample.address, index: paragraph.index });
          }
          return { candidates: found, failure: null };
        } catch (error) {
          if (error instanceof BuildHalt) throw error;
          return { candidates: [], failure: `speech window ${windowIndex + 1}: ${safeMessage(error)}` };
        }
      });
      for (const result of results) {
        candidates.push(...result.candidates);
        if (result.failure) failures.push(result.failure);
      }

      const owners = new Map<string, Set<string>>();
      for (const candidate of candidates) {
        const ids = owners.get(candidate.address) ?? new Set<string>();
        ids.add(candidate.speakerId);
        owners.set(candidate.address, ids);
      }
      const bySpeaker = new Map<string, { address: string; index: number }[]>();
      for (const candidate of candidates) {
        if (owners.get(candidate.address)?.size !== 1) continue;
        bySpeaker.set(candidate.speakerId, [...(bySpeaker.get(candidate.speakerId) ?? []), { address: candidate.address, index: candidate.index }]);
      }
      const samples = new Map([...bySpeaker].map(([id, found]) => [id, varied(found).map((sample) => sample.address)]));
      const stored = await storeSamples(db, options.worldId, samples);
      return {
        windows: windows.length,
        failedWindows: failures,
        checked: candidates.length,
        written: stored.written,
        rejected: stored.rejected,
        stateHash: stored.hash,
      };
    },
  );
}
