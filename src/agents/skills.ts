// A skill is a SKILL.md an agent reads when it needs it: guidance, never rules (rules live in pack.json and are enforced
// by code). The instructions list each skill's name and one line; the loadSkill tool returns the whole text, once.
import { tool, type ModelMessage } from "ai";
import { z } from "zod";

export interface SkillSource {
  /** One entry per skill, at its latest version. A version may be a string or a number (packs count 1, 2, 3). */
  list(): { name: string; description: string; version?: string | number }[];
  /** The skill's full text for a name, or "name@version" for a given version; null when there is no such skill. */
  load(name: string): string | null;
}

/** The most of a skill's text one load puts into a conversation. */
export const MAX_SKILL_CHARS = 12_000;

/** A skill's one identity: "name@version", or the bare name for a source that keeps no versions. */
export const skillId = (name: string, version?: string | number) => (version === undefined || version === "" ? name : `${name}@${version}`);

/** A source over skills held in memory, for tests and for packs already read into code. */
export function memorySkills(skills: Record<string, { description: string; body: string; version?: string | number }>): SkillSource {
  return {
    list: () => Object.entries(skills).map(([name, s]) => ({ name, description: s.description, version: s.version })),
    load: (requested) => {
      const [name, version] = requested.split("@");
      return Object.hasOwn(skills, name) && (version === undefined || version === String(skills[name].version)) ? skills[name].body : null;
    },
  };
}

/** The skill list as instructions text, or nothing when there are no skills. */
export function skillInstructions(source: SkillSource): string {
  const skills = source.list();
  if (!skills.length) return "";
  return ["Skills you can load with loadSkill when one fits the task:", ...skills.map((s) => `- ${s.name}: ${s.description}`)].join("\n");
}

export const LOAD_SKILL = "loadSkill";

/** What a run has loaded, by skill identity ("name@version"). */
export type LoadedSkills = Set<string>;

/**
 * What a request for a skill names, as one identity: "name" is the listed (latest) version, "name@version" that version.
 * A skill the source does not list is not one.
 */
function resolve(source: SkillSource, requested: string): string | null {
  const at = requested.indexOf("@");
  const name = at < 0 ? requested : requested.slice(0, at);
  const listed = source.list().find((s) => s.name === name);
  if (!listed) return null;
  return skillId(name, at < 0 ? listed.version : requested.slice(at + 1));
}

export function loadSkillTool(source: SkillSource, loaded: LoadedSkills = new Set()) {
  return tool({
    description: "Load a skill's full guidance by name. Each skill loads once per run; its text stays in the conversation.",
    inputSchema: z.object({ name: z.string().describe("A name from the skill list") }),
    execute: async ({ name }) => {
      const id = resolve(source, name);
      if (id !== null && loaded.has(id)) return `The skill ${id} is already loaded: its text is earlier in this conversation.`;
      const body = id === null ? null : source.load(name);
      if (id === null || body === null) return `No skill named ${name}. Skills: ${source.list().map((s) => s.name).join(", ")}`;
      loaded.add(id);
      const text = body.length > MAX_SKILL_CHARS ? `${body.slice(0, MAX_SKILL_CHARS)}\n…[cut]` : body;
      return `<skill name="${id}">\n${text}\n</skill>`;
    },
  });
}

const BREAKPOINT = { anthropic: { cacheControl: { type: "ephemeral" } } } as const;
type ToolPart = Extract<Extract<ModelMessage, { role: "tool" }>["content"][number], { type: "tool-result" }>;
const isSkill = (part: ToolPart) => part.toolName === LOAD_SKILL && part.output.type === "text" && part.output.value.startsWith("<skill name=");

/**
 * The messages with one Anthropic cache breakpoint after the latest loaded skill (the instructions hold another), so the
 * skill text is read from the cache on later steps. Only the latest carries it, which keeps the request inside the
 * provider's four breakpoints. Returns the same array when nothing changes.
 */
export function breakpointAfterSkills(messages: ModelMessage[]): ModelMessage[] {
  let latest: ToolPart | undefined;
  for (const m of messages) if (m.role === "tool") for (const part of m.content) if (part.type === "tool-result" && isSkill(part)) latest = part;
  let changed = false;
  const out = messages.map((m) => {
    if (m.role !== "tool") return m;
    const content = m.content.map((part) => {
      if (part.type !== "tool-result" || part.toolName !== LOAD_SKILL) return part;
      const marked = part.providerOptions === BREAKPOINT;
      if (marked === (part === latest)) return part;
      changed = true;
      return { ...part, providerOptions: marked ? undefined : BREAKPOINT };
    });
    return { ...m, content };
  });
  return changed ? out : messages;
}
