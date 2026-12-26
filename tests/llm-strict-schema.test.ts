import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { asSchema } from "ai";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ROMANCE_SHORT } from "@/fixtures/stories/romance";
import { PLAN } from "@/fixtures/stories/settlement";
import * as judge from "@/eval/runner/judge";
import * as proseJudge from "@/eval/prose-quality/judge";
import * as continuity from "@/eval/story-quality/continuity";
import * as qualityStats from "@/eval/story-quality/stats";
import * as script from "@/eval/stress/script";
import * as optimize from "@/src/botrun/optimize";
import * as derive from "@/src/builder/derive/prompt";
import * as edit from "@/src/builder/edit/prompt";
import * as order from "@/src/builder/facts/order";
import * as facts from "@/src/builder/facts/prompt";
import * as frame from "@/src/builder/frame/prompt";
import * as profile from "@/src/builder/profile/prompt";
import * as relationships from "@/src/builder/relationships/prompt";
import * as speech from "@/src/builder/speech/prompt";
import * as seeds from "@/src/builder/seeds/prompt";
import * as situations from "@/src/builder/situations/prompt";
import * as standings from "@/src/builder/standings/prompt";
import * as survey from "@/src/builder/survey/prompt";
import type { PromptModule } from "@/src/llm/call";
import { strictProblems, strictSchema } from "@/src/llm/strict-schema";
import * as binding from "@/src/looks/binding";
import * as looks from "@/src/looks/prompt";
import * as villain from "@/src/quality/villain";
import { getPack, listPacks } from "@/src/packs";
import * as invariants from "@/src/story/checks/invariants";
import * as output from "@/src/story/checks/output";
import * as chronicle from "@/src/story/chronicler/chronicle";
import * as developmental from "@/src/story/telling/developmental";
import * as nextRead from "@/src/story/chronicler/next-read";
import * as reflect from "@/src/story/chronicler/reflect";
import { coverPromptFor } from "@/src/story/cover";
import { youPrompt } from "@/src/story/you";
import * as grade from "@/src/story/grade";
import * as leaks from "@/src/story/leaks";
import * as narrow from "@/src/story/memory/narrow";
import * as record from "@/src/story/memory/record";
import * as repair from "@/src/story/memory/repair";
import { StoryPlan } from "@/src/story/plan";
import { toV2 } from "@/src/story/plan-v2";
import * as planner from "@/src/story/planner";
import { genericLongForm, genericPrompts, plannedFrom, plannedStorySchema } from "@/src/story/planner-generic";
import * as long from "@/src/story/planner-long";
import * as review from "@/src/story/review";
import { choicesPromptFor, titlePrompt } from "@/src/story/telling/choices";
import * as tellingEdit from "@/src/story/telling/edit";
import * as gate from "@/src/story/telling/gate";
import * as telling from "@/src/story/telling/prompt";

// Every prompt asks for its answer in a JSON schema made from its zod schema, and OpenAI refuses a request whose schema
// is outside the strict subset (every property required, no oneOf, objects closed): a refusal on every call of that
// prompt, found only by a paid run. So the schema that is sent is made strict (src/llm/strict-schema.ts), and this holds
// every prompt there is to the subset, with a validator of the subset's own rules, and reads answers back through the
// zod schema the prompt was written with.

const isPrompt = (x: unknown): x is PromptModule<unknown, unknown> =>
  typeof x === "object" && x !== null && "schemaName" in x && "schema" in x && "system" in x && typeof (x as { render?: unknown }).render === "function";

const modules = { binding, judge, proseJudge, continuity, qualityStats, script, optimize, seeds, situations, standings, villain, derive, edit, order, facts, frame, profile, relationships, speech, survey, looks, invariants, output, chronicle, developmental, nextRead, reflect, leaks, narrow, record, repair, planner, long, review, tellingEdit, telling, gate };

/** Every prompt that is a value of a module, and every one a factory makes (for every pack, form and mode it has). */
function allPrompts(): Map<string, PromptModule<unknown, unknown>> {
  const found = new Map<string, PromptModule<unknown, unknown>>();
  const add = (name: string, p: unknown) => {
    if (!isPrompt(p)) throw new Error(`${name} is not a prompt`);
    found.set(`${name} ${p.id}@${p.version}`, p);
  };
  for (const [mod, exports] of Object.entries(modules)) for (const [name, value] of Object.entries(exports)) if (isPrompt(value)) add(`${mod}.${name}`, value);
  for (const mode of ["strict", "lenient"] as const) {
    add(`grade.${mode}`, grade.gradePrompt(mode));
    add(`gradeSections.${mode}`, grade.gradeSectionsPrompt(mode));
  }
  for (const form of [undefined, "letter", "diary", "case-notes", "testimony", "document"] as const) for (const naming of [true, false]) add(`choices.${form}.${naming}`, choicesPromptFor("mystery", naming, form));
  add("title", titlePrompt("mystery"));
  add("you", youPrompt);
  for (const pack of listPacks("genre")) {
    add(`cover.${pack.id}`, coverPromptFor(pack));
    leaks.leakPromptsFor(pack).forEach((p, i) => add(`leaks.${pack.id}.${i}`, p));
    leaks.leakTellingPromptsFor(pack).forEach((p, i) => add(`leaksTold.${pack.id}.${i}`, p));
    if (pack.id === "mystery") continue;
    for (const tellings of [false, true]) {
      const g = genericPrompts(pack, tellings);
      add(`plan.${pack.id}.${tellings}`, g.plan);
      add(`planRepair.${pack.id}.${tellings}`, g.repair);
    }
    const form = genericLongForm(pack);
    for (const [name, p] of Object.entries({ spine: form.spinePrompt, part: form.partPrompt, partRepair: form.partRepairPrompt })) add(`${name}.${pack.id}`, p);
  }
  return found;
}

const prompts = allPrompts();

// The subset Anthropic's structured outputs take, by its documented limitations (platform.claude.com/docs/en/build-with-claude/structured-outputs,
// "JSON Schema limitations"). The Anthropic fallback is sent the same wire as OpenAI, so every prompt's wire is checked against it.
const ANTHROPIC_UNSUPPORTED = ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minLength", "maxLength", "maxItems", "uniqueItems", "oneOf", "not"];
const ANTHROPIC_FORMATS = ["date-time", "time", "date", "duration", "email", "hostname", "uri", "ipv4", "ipv6", "uuid"];
const ANNOTATIONS = ["$schema", "$comment", "title", "description", "default"];

function anthropicProblems(node: unknown, at = "schema"): string[] {
  if (typeof node !== "object" || node === null || Array.isArray(node)) return [`${at}: not a schema`];
  const s = node as Record<string, unknown>;
  const problems = ANTHROPIC_UNSUPPORTED.filter((k) => k in s).map((k) => `${at}: ${k} is not supported`);
  if (typeof s.minItems === "number" && s.minItems > 1) problems.push(`${at}: minItems ${s.minItems} is not supported (0 or 1 only)`);
  if (typeof s.format === "string" && !ANTHROPIC_FORMATS.includes(s.format)) problems.push(`${at}: format ${s.format} is not supported`);
  if (typeof s.pattern === "string" && /\\[bB1-9]|\(\?[=!<]/.test(s.pattern)) problems.push(`${at}: pattern ${s.pattern} uses a feature not supported`);
  if (Array.isArray(s.anyOf) && Object.keys(s).some((k) => k !== "anyOf" && !ANNOTATIONS.includes(k))) problems.push(`${at}: anyOf beside other keywords`);
  const values = [...(Array.isArray(s.enum) ? s.enum : []), ...("const" in s ? [s.const] : [])];
  if (values.some((v) => typeof v === "object" && v !== null)) problems.push(`${at}: enum or const of a complex value`);
  if (s.type === "object" && s.additionalProperties !== false) problems.push(`${at}: an object must set additionalProperties to false`);
  for (const [name, child] of Object.entries((s.properties ?? {}) as Record<string, unknown>)) problems.push(...anthropicProblems(child, `${at}.${name}`));
  if ("items" in s) problems.push(...anthropicProblems(s.items, `${at}[]`));
  if (Array.isArray(s.anyOf)) s.anyOf.forEach((branch, i) => problems.push(...anthropicProblems(branch, `${at}.anyOf[${i}]`)));
  return problems;
}

describe("a numeric bound is not sent, yet the answer is still checked against it", () => {
  it("leaves minimum and maximum out of the wire schema, and refuses an answer outside them", async () => {
    const { wire, schema } = strictSchema(z.object({ n: z.number().int().min(1).max(6) }));
    expect(JSON.stringify(wire)).not.toMatch(/"(minimum|maximum)"/);
    expect((await schema.validate!({ n: 3 })).success).toBe(true);
    expect((await schema.validate!({ n: 7 })).success).toBe(false);
  });
});

describe("the schema every prompt sends", () => {
  it("is in the subset OpenAI's strict structured outputs take, for every prompt there is", () => {
    expect(prompts.size).toBeGreaterThan(60);
    const bad: string[] = [];
    for (const [name, p] of prompts) {
      let wire;
      try {
        wire = strictSchema(p.schema).wire;
      } catch (e) {
        bad.push(`${name}: ${(e as Error).message}`);
        continue;
      }
      for (const problem of strictProblems(wire)) bad.push(`${name}: ${problem}`);
    }
    expect(bad).toEqual([]);
  });

  it("is in the subset Anthropic's structured outputs take for each story check its fallback can send, and refuses the integer bounds it refused on 10 December", () => {
    const checks = [...prompts].filter(([name]) => /^(leaks|leaksTold)\.|^invariants\.fixedFactsPrompt /.test(name));
    expect(checks.length).toBeGreaterThan(4);
    const bad = checks.flatMap(([name, p]) => anthropicProblems(strictSchema(p.schema).wire).map((problem) => `${name}: ${problem}`));
    expect(bad).toEqual([]);
    expect(anthropicProblems(z.toJSONSchema(z.object({ n: z.number().int() }), { target: "draft-7", io: "input", reused: "inline" }))).toContain("schema.n: minimum is not supported");
  });

  it("is built for every prompt in the repository: a file that defines one is listed here", () => {
    // A prompt module is a file with a `schemaName`. The test above reaches the prompts of the files it imports.
    const root = path.resolve(import.meta.dirname, "..");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (name === "node_modules" || name.startsWith(".")) continue;
        if (statSync(full).isDirectory()) walk(full);
        else if (full.endsWith(".ts") && /\bschemaName:/.test(readFileSync(full, "utf8"))) files.push(path.relative(root, full));
      }
    };
    for (const dir of ["src", "eval", "app", "scripts", "lib"]) walk(path.join(root, dir));
    const covered = new Set([
      "eval/runner/judge.ts", "eval/prose-quality/judge.ts", "eval/story-quality/continuity.ts", "eval/story-quality/stats.ts", "eval/stress/script.ts", "src/botrun/optimize.ts", "src/quality/villain.ts",
      "src/builder/seeds/prompt.ts", "src/builder/situations/prompt.ts", "src/builder/standings/prompt.ts",
      "src/builder/derive/prompt.ts", "src/builder/edit/prompt.ts", "src/builder/facts/order.ts", "src/builder/facts/prompt.ts", "src/builder/frame/prompt.ts",
      "src/builder/profile/prompt.ts", "src/builder/relationships/prompt.ts", "src/builder/speech/prompt.ts", "src/builder/survey/prompt.ts", "src/looks/binding.ts", "src/looks/prompt.ts",
      "src/story/checks/invariants.ts", "src/story/checks/output.ts", "src/story/chronicler/chronicle.ts", "src/story/chronicler/next-read.ts",
      "src/story/chronicler/reflect.ts", "src/story/cover.ts", "src/story/grade.ts", "src/story/leaks.ts", "src/story/memory/narrow.ts",
      "src/story/memory/record.ts", "src/story/memory/repair.ts", "src/story/planner-generic.ts", "src/story/planner-fill.ts", "src/story/planner-long.ts", "src/story/planner.ts",
       "scripts/backfill-tags.ts", "src/story/review.ts", "src/story/telling/choices.ts", "src/story/telling/developmental.ts", "src/story/telling/edit.ts", "src/story/telling/gate.ts", "src/story/telling/prompt.ts", "src/story/you.ts",
      // Not prompts: they send and store a prompt's request.
      "src/llm/call.ts", "src/builder/extract/common.ts",
      // The prompt a reader's key is tested with: a "use server" file can export only actions, and its schema is { ok: boolean }.
      "app/settings/actions.ts",
    ]);
    expect(files.filter((f) => !covered.has(f))).toEqual([]);
  });

  it("is checked by a validator that finds what OpenAI refused: the schemas as the SDK made them from zod are not in the subset", () => {
    const raw = (p: PromptModule<unknown, unknown>) => strictProblems(asSchema(p.schema).jsonSchema).join("\n");
    const romance = [...prompts].find(([name]) => name.startsWith("plan.romance.false"))![1];
    expect(raw(romance)).toContain("oneOf is not in the subset");
    expect(raw(planner.plannerPrompt as PromptModule<unknown, unknown>)).toContain("required must list every property (missing parts)");
    expect(strictProblems({ type: "object", properties: { link: { type: "string", format: "uri" } }, required: ["link"], additionalProperties: false })).toEqual(["schema.link: format uri is not in the subset"]);
  });

  describe("makes a schema strict and reads its answers through the zod schema", () => {
    const schema = z.object({
      title: z.string().min(1),
      note: z.string().optional(),
      seat: z.string().nullable().optional(),
      stakes: z.string().nullable().default(null),
      standings: z.array(z.discriminatedUnion("axis", [z.object({ axis: z.literal("trust"), word: z.string(), extra: z.string().optional() }), z.object({ axis: z.literal("love"), word: z.string() })])).optional(),
      names: z.object({ thread: z.string(), target: z.string().nullable() }).optional(),
    });

    it("lists every property as required, optional ones as nullable, and uses anyOf for a union", () => {
      const { wire } = strictSchema(schema);
      expect(strictProblems(wire)).toEqual([]);
      expect(wire.required).toEqual(["title", "note", "seat", "stakes", "standings", "names"]);
      expect(JSON.stringify(wire)).not.toContain("oneOf");
      const standings = (wire.properties as Record<string, { anyOf: { items: { anyOf: unknown[] } }[] }>).standings;
      expect(standings.anyOf[0].items.anyOf).toHaveLength(2);
    });

    it("reads a null in place of an absent optional property as absent, and keeps the null of a property that may be null", async () => {
      const { schema: wire } = strictSchema(schema);
      const answer = { title: "T", note: null, seat: null, stakes: null, standings: [{ axis: "trust", word: "wary", extra: null }, { axis: "love", word: "ardent" }], names: null };
      const result = await wire.validate!(answer);
      expect(result).toEqual({ success: true, value: { title: "T", seat: null, stakes: null, standings: [{ axis: "trust", word: "wary" }, { axis: "love", word: "ardent" }] } });
      expect(result.success && "note" in result.value).toBe(false);
      expect(await wire.validate!({ ...answer, title: "" })).toMatchObject({ success: false });
    });

    it("reads the planners' answers the same with every absent optional property sent as null", async () => {
      // The model's answer to the strict schema: every property there, the absent ones null.
      type Node = { properties?: Record<string, Node & { const?: unknown }>; items?: Node; anyOf?: Node[] };
      const filled = (value: unknown, node: Node): unknown => {
        if (value === null || typeof value !== "object") return value;
        if (node.anyOf) {
          const branch = node.anyOf.find((b) => (b.properties || b.items) && (Array.isArray(value) ? !!b.items : Object.entries(b.properties ?? {}).every(([k, p]) => p.const === undefined || (value as Record<string, unknown>)[k] === p.const)));
          return branch ? filled(value, branch) : value;
        }
        if (Array.isArray(value)) return value.map((v) => filled(v, node.items!));
        if (!node.properties) return value;
        return Object.fromEntries(Object.entries(node.properties).map(([k, p]) => [k, k in value ? filled((value as Record<string, unknown>)[k], p) : null]));
      };
      const legacy = Object.fromEntries(Object.entries(toV2(StoryPlan.parse(PLAN))).filter(([k]) => !["parts", "book", "length", "canon"].includes(k)));
      const form = toV2(StoryPlan.parse(PLAN));
      const acts = form.acts.map(({ beats, ...act }) => ({
        ...act,
        deadline: null,
        throughline: { want: "An answer.", personalStake: "A place is at risk.", opposition: "The account is closed.", change: "A new choice opens." },
        turns: beats.map((event) => ({ event, situationChange: "Her position changes.", viewpointWant: "A clearer answer.", obstacle: "A missing page.", attempt: "She asks for the record.", problemCreated: "The clerk refuses.", characterSubtext: [] })),
      }));
      const hero = {
        pronouns: "she/her",
        standing: "Sent to settle an account nobody else would touch.",
        fear: "Being turned away with nowhere to go.",
        externalWant: "To learn who changed the account.",
        personalWant: "To be trusted without having to beg for it.",
        thingAtRisk: "Her position.",
        whyItMatters: "Her brother's fees depend on her wages.",
        contradiction: "She asks for help, then hides the evidence.",
        vulnerability: "She cannot afford to lose the post.",
        speech: "She answers a hard question with another question.",
      };
      const cast = form.cast.map((c) => ({ ...c, speech: "Short, dry sentences.", agenda: "To keep the house's good name." }));
      const romance = plannedFrom(getPack("genre", "romance")!, ROMANCE_SHORT);
      const romanceCraft = {
        ...romance,
        acts: romance.acts.map((act) => ({
          ...act,
          turns: act.turns.map((turn) => ({ ...turn, attempt: "She asks for the record.", problemCreated: "The clerk refuses." })),
        })),
      };
      const current = Object.fromEntries(Object.entries({ ...form, acts, hero, cast }).filter(([k]) => !["parts", "book", "length", "canon"].includes(k)));
      const answers: [z.ZodType, unknown, boolean][] = [
        [planner.plannerPrompt.schema, { reasoning: "r", plan: legacy }, true],
        // Sent as the model sends it: every nullable property present, so none is absent to read as null.
        [planner.shortPlannersOf(getPack("genre", "mystery")!).plan.schema, { reasoning: "r", plan: current }, false],
        [plannedStorySchema(getPack("genre", "romance")!), JSON.parse(JSON.stringify({ reasoning: "r", plan: romanceCraft })), false],
      ];
      for (const [zod, answer, optionals] of answers) {
        const { wire, schema: strict } = strictSchema(zod);
        const direct = zod.parse(answer);
        const sent = filled(direct, wire as Node);
        if (optionals) expect(JSON.stringify(sent).split("null").length, "the answer has nulls to read").toBeGreaterThan(JSON.stringify(direct).split("null").length);
        expect(await strict.validate!(sent)).toEqual({ success: true, value: direct });
      }
    });

    it("refuses what strict mode cannot say, so no call is made with it", () => {
      expect(() => strictSchema(z.object({ by: z.record(z.string(), z.string()) }))).toThrow(/record/);
      expect(() => strictSchema(z.object({ pair: z.tuple([z.string(), z.number()]) }))).toThrow(/tuple/);
    });
  });
});
