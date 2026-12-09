"use server";
// Bringing a book in and watching it be read. Every action is a public POST endpoint: each checks the editing switch and
// validates its input, and the file is untrusted data until ingestUpload has read it.

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { carryOn as carryOnRunner, ingestUpload, isRightsAnswer, resumeIfIdle, startBuild, stopHere, suggestFromUpload, tryAgain, MAX_UPLOAD_BYTES } from "@/src/builder/job";
import type { Db } from "@/src/db";
import type { BuildJobSummary } from "@/src/builder/job";
import { viewerDb } from "@/src/viewer/queries";
import { assertEditing, EditingOff } from "@/src/world/edits";

export type Suggestion = { ok: true; title: string; author: string | null } | { ok: false; error: string } | null;
export type BringIn = { error: string; goOn?: string } | null;
export type StartResult = { error: string } | null;

const NO_FILE = "Choose the file that holds your book.";

/** The file in a form as the bytes and name ingestUpload reads, or the sentence to show when it can't be taken. */
async function fileOf(form: FormData): Promise<{ file: { name: string; content: Uint8Array } } | { error: string }> {
  const file = form.get("file");
  if (!(file instanceof File) || !file.name) return { error: NO_FILE };
  // Checked before the bytes are read into memory.
  if (file.size > MAX_UPLOAD_BYTES) {
    return { error: `This file is ${(file.size / 1024 / 1024).toFixed(1)} MB and we read files up to ${MAX_UPLOAD_BYTES / 1024 / 1024} MB: bring in the book without pictures or other material around the text.` };
  }
  return { file: { name: file.name, content: new Uint8Array(await file.arrayBuffer()) } };
}

/** A guess at the title and author, for the person to confirm. Nothing is stored. */
export async function suggest(_: Suggestion, form: FormData): Promise<Suggestion> {
  try {
    assertEditing();
  } catch (e) {
    if (e instanceof EditingOff) return { ok: false, error: e.message };
    throw e;
  }
  const taken = await fileOf(form);
  if ("error" in taken) return { ok: false, error: taken.error };
  const found = suggestFromUpload(taken.file);
  return found.ok ? { ok: true, title: found.title, author: found.author } : { ok: false, error: found.message };
}

/** Brings the book in and goes to the check page; nothing is read for meaning and nothing is spent. */
export async function bringIn(_: BringIn, form: FormData): Promise<BringIn> {
  let target: string;
  try {
    assertEditing();
    const taken = await fileOf(form);
    if ("error" in taken) return { error: taken.error };
    const rights = form.get("rights");
    if (!isRightsAnswer(rights)) return { error: "Choose whose book it is to go on." };
    const title = z.string().max(300).parse(form.get("title") ?? "");
    const author = z.string().max(200).parse(form.get("author") ?? "");
    const result = await ingestUpload(viewerDb(), { file: taken.file, title, author: author || null, rights });
    if (!result.ok) return { error: result.message, goOn: result.workId ? `/worlds/new/${result.workId}` : undefined };
    target = `/worlds/new/${result.work.id}?rights=${rights}`;
  } catch (e) {
    if (e instanceof EditingOff) return { error: e.message };
    if (e instanceof z.ZodError) return { error: "The title or author is too long." };
    throw e;
  }
  redirect(target);
}

/** Starts reading: makes the job, sets the runner going after the response, and goes to the page that follows it. */
export async function startReading(_: StartResult, form: FormData): Promise<StartResult> {
  let target: string;
  try {
    assertEditing();
    const workId = z.uuid().parse(form.get("workId"));
    const rights = form.get("rights");
    if (!isRightsAnswer(rights)) return { error: "The rights answer is missing: bring the book in again." };
    const cap = Number(String(form.get("cap") ?? "").replace(/^\$/, ""));
    const db = viewerDb();
    const job = await startBuild(db, { workId, capUsd: cap, rights });
    after(() => resumeIfIdle(db, job.id));
    target = `/worlds/reading/${job.id}`;
  } catch (e) {
    if (e instanceof EditingOff) return { error: e.message };
    if (e instanceof z.ZodError) return { error: "This book isn't brought in: choose the file again." };
    if (e instanceof Error) return { error: e.message };
    throw e;
  }
  redirect(target);
}

/**
 * The runner's carryOn takes the paused job's cap as the page showed it and the cap offered, and applies only if the job is
 * still paused at that cap, so a second press does nothing. Typed here as that shape.
 */
const carryOn = carryOnRunner as unknown as (db: Db, jobId: string, offer: { fromCapUsd: number; toCapUsd: number }) => Promise<BuildJobSummary | null>;

const money = z.coerce.number().positive().max(1000);

export type Answer = { error: string } | null;

/** The three answers on the reading page. */
export async function answerBuild(_: Answer, form: FormData): Promise<Answer> {
  try {
    assertEditing();
    const jobId = z.uuid().parse(form.get("jobId"));
    const intent = z.enum(["carry-on", "stop", "try-again"]).parse(form.get("intent"));
    const db = viewerDb();
    if (intent === "stop") {
      await stopHere(db, jobId);
    } else if (intent === "try-again") {
      if (!(await tryAgain(db, jobId))) return { error: "This reading hasn't stopped on a problem, so there is nothing to try again." };
      after(() => resumeIfIdle(db, jobId));
    } else {
      const fromCapUsd = money.parse(form.get("fromCap"));
      const toCapUsd = money.parse(form.get("toCap"));
      if (toCapUsd <= fromCapUsd) return { error: "That limit is no higher than the one the reading stopped at." };
      if (!(await carryOn(db, jobId, { fromCapUsd, toCapUsd }))) return { error: "This reading has already been answered, or its limit has changed: reload the page." };
      after(() => resumeIfIdle(db, jobId));
    }
  } catch (e) {
    if (e instanceof EditingOff) return { error: e.message };
    if (e instanceof z.ZodError) return { error: "That isn't something we can do." };
    throw e;
  }
  refresh();
  return null;
}
