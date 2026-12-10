// The spend of a bot run. Every paid call the bots cause runs inside a key scope owned by "botrun" (so model_call rows
// carry key_owner = 'botrun', never the site's, and the site's daily spend does not see them) and inside a run budget:
// callStructured, the writer's stream, agent steps and embeddings each reserve their worst case against it before the
// call is sent, and throw BuildHalt when the cap would be passed (src/llm/budget.ts). What a call really cost is
// counted when it is recorded. Nothing here reads a key or sends a call.
import { RunBudget } from "@/src/llm/budget";
import type { Role } from "@/src/llm/catalog";
import { SITE_EFFORTS, siteModelFor } from "@/src/llm/providers";
import type { KeyScope } from "@/src/llm/scope";
import type { Halt } from "./types";

/** The spend owner of every bot's paid calls. */
export const BOT_OWNER = "botrun";

/** A model named on the command line: the provider and the model, never an effort (each production call sets its own). */
export interface ModelSpec {
  provider: "openai" | "anthropic";
  model: string;
  effort: string | null;
}

const KEY_ENV = { openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY" } as const;
const ROLES: Role[] = ["strong", "prose", "small"];

/** A run's cap, with what has been spent under it so far. */
export class BotBudget extends RunBudget {
  spentUsd = 0;

  constructor(readonly capUsd: number) {
    super(capUsd);
  }

  override note(usd: number) {
    this.spentUsd += usd;
    super.note(usd);
  }

  /** Why new calls are refused, once the cap would be passed. */
  get stopped(): Halt | null {
    return this.halt ? { reason: this.halt.reason, message: this.halt.message } : null;
  }
}

/**
 * The key scope every bot call runs in: one model for every role when `model` is given, else the models the site runs
 * each role on, on OpenAI. A role on the model the site runs it on also runs at the effort the site's keys send for it
 * (SITE_EFFORTS: xhigh for prose and small, high for strong), so cost and latency are what readers get; a role on another
 * model keeps the effort each call site asks for. Embeddings (story memory) use the OpenAI key either way. The key is read
 * here and goes no further than the scope.
 */
export function botScope(model: ModelSpec | null, env: Record<string, string | undefined> = process.env, owner = BOT_OWNER): KeyScope {
  const provider = model?.provider ?? "openai";
  const apiKey = env[KEY_ENV[provider]];
  if (!apiKey) throw new Error(`no key for ${provider}: set ${KEY_ENV[provider]}`);
  const models = Object.fromEntries(ROLES.map((role) => [role, model?.model ?? siteModelFor(role)])) as Record<Role, string>;
  const efforts = Object.fromEntries(ROLES.filter((role) => provider === "openai" && models[role] === siteModelFor(role)).map((role) => [role, SITE_EFFORTS[role]]));
  return { owner, provider, apiKey, models, ...(Object.keys(efforts).length ? { efforts } : {}) };
}

export const modelLabel = (model: ModelSpec | null) => (model ? `${model.provider}/${model.model}` : `openai/site defaults (${ROLES.map((r) => `${r} ${siteModelFor(r)} ${SITE_EFFORTS[r]}`).join(", ")})`);
