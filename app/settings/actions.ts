"use server";

// The settings page's actions: save, test and delete a reader's own key, choose its models, set its monthly limit.
// Each acts on the reader the cookie names and on nothing else. A key arrives only in saveKey, goes straight into
// encrypted storage, and is never returned, logged or put in a message; the status these return is plain words.
import { APICallError, wrapLanguageModel } from "ai";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currentReader } from "@/src/identity/reader";
import { keysEnabled, validKeyShape } from "@/src/keys/crypto";
import {
  deleteReaderKey,
  openReaderKey,
  readerKeySettings,
  saveReaderKey,
  updateReaderKeySettings,
  type KeyModels,
  type KeyPreset,
} from "@/src/keys/store";
import { callStructured, type PromptModule } from "@/src/llm/call";
import { isOfferedModel, offeredModels, PRESETS, presetModels, PROVIDER_IDS, ROLES } from "@/src/llm/catalog";
import { liveModels, modelAvailable } from "@/src/llm/models-live";
import { roleChoice } from "@/src/llm/providers";
import { redactSecrets } from "@/src/llm/redact";
import { withKeyScope } from "@/src/llm/scope";
import { storyDb } from "@/src/story/service";

export type Status = { ok: boolean; message: string } | null;

const PAGE = "/settings";
const MIN_CAP_USD = 0.5;
const MAX_CAP_USD = 1000;

const refuse = (message: string): Status => ({ ok: false, message });
const done = (message: string): Status => {
  revalidatePath(PAGE);
  return { ok: true, message };
};

const NO_KEY = "No key is saved for this browser yet.";

const KeyForm = z.object({
  provider: z.enum(PROVIDER_IDS),
  apiKey: z.string().max(512),
  preset: z.enum(PRESETS).optional(),
});

/** Saves a key, sealed. A reader who has none gets a reader id (a cookie) here; nowhere else on this page. */
export async function saveKey(_previous: Status, formData: FormData): Promise<Status> {
  if (!keysEnabled()) return refuse("Keys cannot be saved on this server.");
  const form = KeyForm.safeParse({
    provider: formData.get("provider"),
    apiKey: formData.get("apiKey"),
    preset: formData.get("preset") ?? undefined,
  });
  if (!form.success) {
    return refuse(form.error.issues.some((issue) => issue.path[0] === "provider") ? "Choose OpenAI, Anthropic or OpenCode." : "That does not look like a key.");
  }
  const apiKey = validKeyShape(form.data.provider, form.data.apiKey);
  if (!apiKey) return refuse("That does not look like a key.");

  const reader = await currentReader({ create: true });
  if (!reader) return refuse("Your browser would not keep the cookie this needs.");
  const db = storyDb();
  try {
    // Replacing a key on the same provider keeps the models chosen; the limit is kept whichever provider.
    const existing = await readerKeySettings(db, reader.id);
    const keep = existing && existing.provider === form.data.provider && !form.data.preset;
    const preset: KeyPreset = keep ? existing.preset : (form.data.preset ?? "balanced");
    const models = keep ? existing.models : presetModels(form.data.provider, preset === "custom" ? "balanced" : preset);
    await saveReaderKey(db, reader.id, { provider: form.data.provider, apiKey, preset, models, capUsd: existing?.capUsd ?? null });
  } catch {
    console.error("saving a reader key failed");
    return refuse("The key could not be saved. Try again in a moment.");
  }
  return done("Saved. It is encrypted, used only on our server, and never shown again.");
}

const keyTest: PromptModule<null, { ok: boolean }> = {
  id: "settings.key-test",
  version: 1,
  system: "You answer in JSON.",
  schemaName: "key_test",
  schema: z.object({ ok: z.boolean() }),
  render: () => "Answer with ok true.",
};

/** What a failed test says: the status code and nothing else the provider sent. */
function refusal(status: number | undefined, reached: boolean): string {
  if (status === 401 || status === 403) return `The provider refused this key (${status}).`;
  if (status === 429) return "The provider is limiting this key, or it is out of credit (429).";
  if (status !== undefined) return `The provider answered with an error (${status}).`;
  return reached ? "The provider answered, but not in the form we expected." : "The provider could not be reached.";
}

/** One tiny call on the saved key, recorded as the reader's own spend, and a look at which models the account can use. */
export async function testKey(): Promise<Status> {
  const reader = await currentReader();
  if (!reader) return refuse(NO_KEY);
  const db = storyDb();
  const opened = await openReaderKey(db, reader.id);
  if (!opened) return refuse(`${NO_KEY} If you saved one, it has to be entered again.`);

  let status: number | undefined;
  let reached = false;
  const scope = { owner: reader.id, provider: opened.provider, apiKey: opened.apiKey, models: opened.models };
  try {
    const result = await withKeyScope(scope, async () => {
      const choice = roleChoice("small", "low");
      // The model reports a refusal's status code only on its error, which callStructured keeps as text.
      const languageModel = wrapLanguageModel({
        model: choice.languageModel as Parameters<typeof wrapLanguageModel>[0]["model"],
        middleware: {
          wrapGenerate: async ({ doGenerate }) => {
            try {
              const answered = await doGenerate();
              reached = true;
              return answered;
            } catch (error) {
              if (APICallError.isInstance(error)) status = error.statusCode;
              throw error;
            }
          },
        },
      });
      return callStructured(
        { db, stage: "key-test", tier: "small", choice: { ...choice, languageModel }, noRetry: true, maxOutputTokens: 64 },
        keyTest,
        null,
      );
    });
    if (!result.ok) return refuse(redactSecrets(refusal(status, reached), opened.apiKey));
  } catch {
    return refuse("The test could not run. Check the models chosen below, then try again.");
  }

  const live = await liveModels(opened.provider, opened.provider === "opencode" ? null : opened.apiKey);
  const hidden = offeredModels(opened.provider).filter((model) => !modelAvailable(live, model.id)).length;
  const note = !live
    ? " We could not read the provider’s list of models, so all of ours are offered."
    : hidden
      ? ` ${hidden} of the models we offer are not available on this account and are greyed out.`
      : "";
  revalidatePath(PAGE);
  return { ok: true, message: `This key works.${note}` };
}

/** Removes the saved key. Work of the reader's still being written then runs on the site's own key. */
export async function deleteKey(): Promise<Status> {
  const reader = await currentReader();
  if (!reader) return refuse(NO_KEY);
  await deleteReaderKey(storyDb(), reader.id);
  return done("The key is deleted.");
}

const ModelsForm = z.object({
  preset: z.enum([...PRESETS, "custom"]),
  strong: z.string().max(64).optional(),
  prose: z.string().max(64).optional(),
  small: z.string().max(64).optional(),
});

/** A preset, or "custom" with one model per role; each must be pinned for the saved provider and have a price. */
export async function saveModels(_previous: Status, formData: FormData): Promise<Status> {
  const reader = await currentReader();
  if (!reader) return refuse(NO_KEY);
  const form = ModelsForm.safeParse({
    preset: formData.get("preset"),
    strong: formData.get("strong") ?? undefined,
    prose: formData.get("prose") ?? undefined,
    small: formData.get("small") ?? undefined,
  });
  if (!form.success) return refuse("Choose Best, Balanced, Thrifty or your own models.");
  const db = storyDb();
  const saved = await readerKeySettings(db, reader.id);
  if (!saved) return refuse(NO_KEY);

  let models: KeyModels;
  if (form.data.preset === "custom") {
    const chosen = {} as KeyModels;
    for (const role of ROLES) {
      const model = form.data[role];
      if (!model || !isOfferedModel(saved.provider, model)) return refuse("One of those models is not offered for this provider.");
      chosen[role] = model;
    }
    models = chosen;
  } else {
    models = presetModels(saved.provider, form.data.preset);
  }
  if (!(await updateReaderKeySettings(db, reader.id, { preset: form.data.preset, models, capUsd: saved.capUsd }))) return refuse(NO_KEY);
  return done("Models saved.");
}

/** The dollars as typed ("5", "7.50", "$12"), or null when it is not an amount of dollars and cents. */
function dollars(text: string): number | null {
  const typed = text.trim().replace(/^\$\s*/, "");
  return /^\d{1,4}(\.\d{1,2})?$/.test(typed) ? Number(typed) : null;
}

/** The monthly limit on the key's spend: empty means none; otherwise 0.50 to 1,000 dollars. */
export async function saveCap(_previous: Status, formData: FormData): Promise<Status> {
  const reader = await currentReader();
  if (!reader) return refuse(NO_KEY);
  const typed = formData.get("cap");
  if (typeof typed !== "string" || typed.length > 32) return refuse("Enter a limit in dollars, or leave it empty for none.");
  let capUsd: number | null = null;
  if (typed.trim() !== "") {
    capUsd = dollars(typed);
    if (capUsd === null) return refuse("Use dollars and cents, like 5 or 7.50.");
    if (capUsd < MIN_CAP_USD || capUsd > MAX_CAP_USD) return refuse("The limit can be from $0.50 to $1,000 a month.");
  }
  const db = storyDb();
  const saved = await readerKeySettings(db, reader.id);
  if (!saved) return refuse(NO_KEY);
  await updateReaderKeySettings(db, reader.id, { preset: saved.preset, models: saved.models, capUsd });
  return done(capUsd === null ? "No monthly limit." : `Monthly limit set to $${capUsd.toFixed(2)}.`);
}
