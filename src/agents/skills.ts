// A skill is a SKILL.md an agent reads when it needs it. The instructions list each skill's name and one line; the
// loadSkill tool returns the whole text. Where the skills come from (bundled packs) is the source's business.
import { tool } from "ai";
import { z } from "zod";

export interface SkillSource {
  list(): { name: string; description: string }[];
  /** The skill's full text, or null when there is no such skill. */
  load(name: string): string | null;
}

/** A source over skills held in memory, for tests and for packs already read into code. */
export function memorySkills(skills: Record<string, { description: string; body: string }>): SkillSource {
  return {
    list: () => Object.entries(skills).map(([name, s]) => ({ name, description: s.description })),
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

export function loadSkillTool(source: SkillSource) {
  return tool({
    description: "Load a skill's full instructions by name.",
    inputSchema: z.object({ name: z.string().describe("A name from the skill list") }),
    execute: async ({ name }) => {
      const body = source.load(name);
      return body === null ? `No skill named ${name}. Skills: ${source.list().map((s) => s.name).join(", ")}` : `<skill name="${name}">\n${body}\n</skill>`;
    },
  });
}
