// A skill is a SKILL.md an agent reads when it needs it: guidance, never rules (rules live in pack.json and are enforced
// by code). The instructions list each skill's name and one line; the loadSkill tool returns the whole text, once.
import { tool } from "ai";
import { z } from "zod";

export interface SkillSource {
  /** `version` is recorded on every model_call row made after the skill was loaded. */
  list(): { name: string; description: string; version?: string }[];
  /** The skill's full text, or null when there is no such skill. */
  load(name: string): string | null;
}

/** The most of a skill's text one load puts into a conversation. */
export const MAX_SKILL_CHARS = 12_000;

/** A source over skills held in memory, for tests and for packs already read into code. */
export function memorySkills(skills: Record<string, { description: string; body: string; version?: string }>): SkillSource {
  return {
    list: () => Object.entries(skills).map(([name, s]) => ({ name, description: s.description, version: s.version })),
    load: (name) => (Object.hasOwn(skills, name) ? skills[name].body : null),
  };
}

/** The skill list as instructions text, or nothing when there are no skills. */
export function skillInstructions(source: SkillSource): string {
  const skills = source.list();
  if (!skills.length) return "";
  return ["Skills you can load with loadSkill when one fits the task:", ...skills.map((s) => `- ${s.name}: ${s.description}`)].join("\n");
}

export const LOAD_SKILL = "loadSkill";

/** What a run has loaded: skill name to version (or "" when the source gives none). */
export type LoadedSkills = Map<string, string>;

export const loadedLabels = (loaded: LoadedSkills) => [...loaded].map(([name, version]) => (version ? `${name}@${version}` : name));

export function loadSkillTool(source: SkillSource, loaded: LoadedSkills = new Map()) {
  return tool({
    description: "Load a skill's full guidance by name. Each skill loads once per run; its text stays in the conversation.",
    inputSchema: z.object({ name: z.string().describe("A name from the skill list") }),
    execute: async ({ name }) => {
      if (loaded.has(name)) return `The skill ${name} is already loaded: its text is earlier in this conversation.`;
      const body = source.load(name);
      if (body === null) return `No skill named ${name}. Skills: ${source.list().map((s) => s.name).join(", ")}`;
      loaded.set(name, source.list().find((s) => s.name === name)?.version ?? "");
      const text = body.length > MAX_SKILL_CHARS ? `${body.slice(0, MAX_SKILL_CHARS)}\n…[cut]` : body;
      return `<skill name="${name}">\n${text}\n</skill>`;
    },
  });
}
