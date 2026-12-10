// Grading in layers (plan/book-engine J3, MAI cascaded graders): rule checks in code decide first; a strict model grader
// decides next; a lenient one only when the strict one failed the work; and where those two disagree, or no model could
// grade, a person decides ("dispute"). Each stage that is not needed is not paid for.
//
// The model graders run on another model family than the work they grade: a grader of the production family shares its
// habits and blind spots, so a chapter or a check it wrote would be graded by itself. Where production runs on OpenAI the
// grader runs on Anthropic, and the other way round; QUALITY_GRADER=provider/model names one instead.
import { isOfferedModel, isProviderId, presetModels, type ProviderId } from "@/src/llm/catalog";
import { namedChoice, siteModelFor, type ModelChoice } from "@/src/llm/providers";
import { currentKeyScope, type KeyScope } from "@/src/llm/scope";

export const STAGES = ["code", "strict", "lenient", "dispute"] as const;
export type Stage = (typeof STAGES)[number];

/** Which stage decided, what it decided, and why in a line. A dispute is for a person; it is neither a pass nor a fail. */
export interface Decision {
  stage: Stage;
  outcome: "pass" | "fail" | "dispute";
  reason: string;
}

interface Passing {
  pass: boolean;
}

/**
 * The cascade's decision from what each stage found. A stage that was not run, or could not grade, is null.
 * - code fails: fail, whatever a model would say; the rules are not a matter of opinion.
 * - strict passes: pass. A strict grader's pass needs no second opinion.
 * - strict fails, lenient fails: fail. Even the grader that gives the benefit of the doubt fails it.
 * - strict fails, lenient passes, or only one grader could answer and it passes: dispute, for a person.
 */
export function decide(code: Passing, strict: Passing | null, lenient: Passing | null): Decision {
  if (!code.pass) return { stage: "code", outcome: "fail", reason: "a rule check failed" };
  if (strict?.pass) return { stage: "strict", outcome: "pass", reason: "the strict grader passed it" };
  if (!strict && !lenient) return { stage: "dispute", outcome: "dispute", reason: "no model grader could grade it" };
  if (!lenient) return { stage: "dispute", outcome: "dispute", reason: "the strict grader failed it and the lenient one could not grade it" };
  if (!lenient.pass) return { stage: "lenient", outcome: "fail", reason: strict ? "both graders failed it" : "the lenient grader failed it and the strict one could not grade it" };
  return { stage: "dispute", outcome: "dispute", reason: strict ? "the strict grader failed it and the lenient one passed it" : "only the lenient grader could grade it, and it passed" };
}

export interface Cascade<V extends Passing, C extends Passing = Passing> {
  code: C;
  strict: V | null;
  lenient: V | null;
  decision: Decision;
}

/**
 * Runs the stages in order and stops at the first that decides: the model graders are not called when code fails the work,
 * and the lenient grader is not called when the strict one passes it. A grader that cannot answer returns null.
 */
export async function runCascade<V extends Passing, C extends Passing = Passing>(code: C, graders: { strict: () => Promise<V | null>; lenient: () => Promise<V | null> }): Promise<Cascade<V, C>> {
  if (!code.pass) return { code, strict: null, lenient: null, decision: decide(code, null, null) };
  const strict = await graders.strict();
  if (strict?.pass) return { code, strict, lenient: null, decision: decide(code, strict, null) };
  const lenient = await graders.lenient();
  return { code, strict, lenient, decision: decide(code, strict, lenient) };
}

export type Family = "openai" | "anthropic";

type Env = Record<string, string | undefined>;

/** The family a model belongs to, from its name first (a gateway serves both) and its provider after; null when neither says. */
export function familyOf(model: string, provider?: string): Family | null {
  if (model.startsWith("claude")) return "anthropic";
  if (model.startsWith("gpt")) return "openai";
  return provider === "openai" || provider === "anthropic" ? provider : null;
}

export const otherFamily = (family: Family): Family => (family === "openai" ? "anthropic" : "openai");

export interface GraderConfig {
  provider: Exclude<ProviderId, "opencode">;
  model: string;
  /** False when the grader is of the production family, which only an explicit QUALITY_GRADER can make it. */
  independent: boolean;
}

/** What production's small model is right now: the reader's own when a key is in scope, else the site's. */
function productionModel(): { provider: string; model: string } {
  const scope = currentKeyScope();
  return scope ? { provider: scope.provider, model: scope.models.small } : { provider: "openai", model: siteModelFor("small") };
}

/**
 * The model that grades: QUALITY_GRADER (provider/model, pinned and priced) when set, else the model of the family that
 * production is not running on, small by default and the strong one for a judge that ranks whole chapters. Production is the site's small model, or the reader's when their key is in scope.
 */
export function graderConfig(env: Env = process.env, role: "small" | "strong" = "small"): GraderConfig {
  const production = productionModel();
  const family = familyOf(production.model, production.provider);
  const named = env.QUALITY_GRADER?.trim();
  if (named) {
    const [provider, model] = named.split("/");
    if (!isProviderId(provider) || provider === "opencode" || !model || !isOfferedModel(provider, model)) {
      throw new Error(`QUALITY_GRADER is provider/model on openai or anthropic, pinned and priced (for example anthropic/claude-haiku-5-5), not "${named}"`);
    }
    return { provider, model, independent: familyOf(model, provider) !== family };
  }
  const provider = family === null ? "anthropic" : otherFamily(family);
  return { provider, model: presetModels(provider, "balanced")[role], independent: true };
}

/** The grader's model for one call, paid by the site's key of its provider. Throws where that key is not set. */
export const graderChoice = (reasoningEffort: string | null, config = graderConfig()): ModelChoice => namedChoice(config.provider, config.model, reasoningEffort);

const KEY_ENV: Record<GraderConfig["provider"], string> = { openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY" };

/**
 * The grader as a key scope, for work whose own calls pick their model by role (the memory checks): inside it every role
 * runs on the grader's model, and the calls are recorded under the owner "quality-grader", not as the site's story spend.
 */
export function graderScope(config = graderConfig(), env: Env = process.env): KeyScope {
  const apiKey = env[KEY_ENV[config.provider]];
  if (!apiKey) throw new Error(`No key for ${config.provider}: set ${KEY_ENV[config.provider]}`);
  return { owner: "quality-grader", provider: config.provider, apiKey, models: { strong: config.model, prose: config.model, small: config.model } };
}
