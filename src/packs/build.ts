// Node only, never bundled: reads packs/<kind>/<id>@<version>/, checks every pack, and renders src/packs/generated.ts
// (scripts/build-packs.ts writes it; tests/packs.test.ts checks the committed file is current).
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PACK_KINDS, PACK_SCHEMAS, type GeneratedPack, type PackKind } from "./schema";

export const PACKS_DIR = path.join(process.cwd(), "packs");
export const GENERATED_FILE = path.join(process.cwd(), "src", "packs", "generated.ts");

const DESCRIPTION_MAX = 400;
/** A skill's prose is read into an agent's context when it loads, so it stays short: about 2,500 tokens. */
export const SKILL_MAX = 10_000;
const FOLDER = /^([a-z][a-z0-9-]{0,39})@([1-9]\d*)$/;

const unquote = (value: string) => {
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) return JSON.parse(value) as string;
  if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) return value.slice(1, -1);
  return value;
};

/** A SKILL.md: frontmatter of single-line `name` and `description` between --- lines, then the prose. */
export function parseSkill(text: string): { name: string; description: string; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) throw new Error("it must begin with frontmatter between --- lines");
  const fields = new Map<string, string>();
  for (const line of match[1].split(/\r?\n/).filter((l) => l.trim())) {
    const field = /^([a-z]+):\s*(.*)$/.exec(line);
    if (!field || !["name", "description"].includes(field[1])) throw new Error(`frontmatter line "${line}" is not a name or description`);
    fields.set(field[1], unquote(field[2].trim()));
  }
  const name = fields.get("name");
  const description = fields.get("description");
  if (!name) throw new Error("frontmatter needs a name");
  if (!description) throw new Error("frontmatter needs a description");
  return { name, description, body: match[2].trim() };
}

const names = (dir: string) => readdir(dir, { withFileTypes: true }).then((entries) => entries.filter((e) => e.isDirectory()).map((e) => e.name).sort());

/** Every pack under packs/, checked and in order (kind, id, version). Throws one error listing every problem. */
export async function readPacks(root = PACKS_DIR): Promise<GeneratedPack[]> {
  const packs: GeneratedPack[] = [];
  const problems: string[] = [];
  for (const kind of await names(root)) {
    if (!(PACK_KINDS as readonly string[]).includes(kind)) {
      problems.push(`packs/${kind}: not a kind of pack (${PACK_KINDS.join(", ")})`);
      continue;
    }
    for (const folder of await names(path.join(root, kind))) {
      const where = `packs/${kind}/${folder}`;
      const named = FOLDER.exec(folder);
      if (!named) {
        problems.push(`${where}: a pack's folder is <id>@<version>, such as mystery@1`);
        continue;
      }
      const [id, version] = [named[1], Number(named[2])];
      try {
        const skill = parseSkill(await readFile(path.join(root, kind, folder, "SKILL.md"), "utf8"));
        if (skill.name !== id) problems.push(`${where}/SKILL.md: name is "${skill.name}", not "${id}"`);
        if (!/^Load when /.test(skill.description)) problems.push(`${where}/SKILL.md: description is one line that says when to load it, beginning "Load when "`);
        if (skill.description.length > DESCRIPTION_MAX) problems.push(`${where}/SKILL.md: description is over ${DESCRIPTION_MAX} characters`);
        if (skill.body.length > SKILL_MAX) problems.push(`${where}/SKILL.md: ${skill.body.length} characters of prose; the most is ${SKILL_MAX}`);
        if (!skill.body) problems.push(`${where}/SKILL.md: no prose after the frontmatter`);
        const data: unknown = JSON.parse(await readFile(path.join(root, kind, folder, "pack.json"), "utf8"));
        const parsed = PACK_SCHEMAS[kind as PackKind].safeParse(data);
        if (!parsed.success) {
          for (const i of parsed.error.issues) problems.push(`${where}/pack.json: ${i.path.join(".") || "(top)"}: ${i.message}`);
          continue;
        }
        if (parsed.data.kind !== kind) problems.push(`${where}/pack.json: kind is "${parsed.data.kind}", not "${kind}"`);
        if (parsed.data.id !== id) problems.push(`${where}/pack.json: id is "${parsed.data.id}", not "${id}"`);
        if (parsed.data.version !== version) problems.push(`${where}/pack.json: version is ${parsed.data.version}, not ${version}`);
        packs.push({ kind: kind as PackKind, id, version, description: skill.description, skill: skill.body, data });
      } catch (e) {
        problems.push(`${where}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  // Skills share one namespace, so an id belongs to one kind.
  for (const id of new Set(packs.map((p) => p.id))) {
    const kinds = new Set(packs.filter((p) => p.id === id).map((p) => p.kind));
    if (kinds.size > 1) problems.push(`"${id}" is the id of packs of more than one kind (${[...kinds].join(", ")})`);
  }
  // A look names the image style its pictures are drawn with, and the style must be built.
  const styles = new Set(packs.filter((p) => p.kind === "image").map((p) => p.id));
  for (const look of packs.filter((p) => p.kind === "look")) {
    const style = (look.data as { kit?: { pictures?: { style?: string } } }).kit?.pictures?.style;
    if (style && !styles.has(style)) problems.push(`packs/look/${look.id}@${look.version}: pictures.style "${style}" is not an image pack`);
  }
  if (problems.length) throw new Error(`packs fail their checks:\n${problems.map((p) => `- ${p}`).join("\n")}`);
  return packs.sort((a, b) => PACK_KINDS.indexOf(a.kind) - PACK_KINDS.indexOf(b.kind) || a.id.localeCompare(b.id) || a.version - b.version);
}

/** The text of src/packs/generated.ts for these packs. */
export function renderGenerated(packs: GeneratedPack[]): string {
  return `// Generated by scripts/build-packs.ts from packs/: run \`npm run packs\` after changing a pack, and commit the result. Do not edit.
import type { GeneratedPack } from "./schema";

export const GENERATED_PACKS: readonly GeneratedPack[] = ${JSON.stringify(packs, null, 2)};
`;
}
