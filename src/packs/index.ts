// The packs, as the build step bundled them (generated.ts): Workers have no filesystem, so nothing here reads one.
import { GENERATED_PACKS } from "./generated";
import { PACK_SCHEMAS, type GeneratedPack, type PackKind, type PackOf } from "./schema";

/** A pack with the description and prose of its SKILL.md. */
export type LoadedPack<K extends PackKind = PackKind> = PackOf<K> & { description: string; skill: string };

const loaded = new Map<GeneratedPack, LoadedPack>();

/** The pack as the kind its caller asked for: the kind is checked when the caller filters by it. */
const asKind = <K extends PackKind>(pack: LoadedPack) => pack as unknown as LoadedPack<K>;

function load(raw: GeneratedPack): LoadedPack {
  let pack = loaded.get(raw);
  if (!pack) {
    // The build checked it; parsing again types it and fails loudly if the generated file was edited by hand.
    pack = { ...PACK_SCHEMAS[raw.kind].parse(raw.data), description: raw.description, skill: raw.skill };
    loaded.set(raw, pack);
  }
  return pack;
}

const inOrder = (a: GeneratedPack, b: GeneratedPack) => a.id.localeCompare(b.id) || a.version - b.version;

/** Every pack of a kind, by id and then version. */
export function listPacks<K extends PackKind>(kind: K): LoadedPack<K>[] {
  return GENERATED_PACKS.filter((p) => p.kind === kind)
    .sort(inOrder)
    .map((p) => asKind<K>(load(p)));
}

/** One pack of each id, the latest version of it, by id: what a person is offered to choose from (the earlier versions are what stories stored under them are read in). */
export function latestPacks<K extends PackKind>(kind: K): LoadedPack<K>[] {
  const all = listPacks(kind);
  return all.filter((p, i) => all[i + 1]?.id !== p.id);
}

/** A pack by id: the given version, or the latest. Undefined when there is none; a story that records a pack it cannot find cannot be replayed. */
export function getPack<K extends PackKind>(kind: K, id: string, version?: number): LoadedPack<K> | undefined {
  const found = GENERATED_PACKS.filter((p) => p.kind === kind && p.id === id && (version === undefined || p.version === version)).sort(inOrder);
  const raw = found.at(-1);
  return raw && asKind<K>(load(raw));
}

/** What an agent's skill tool reads: the shape src/agents/skills.ts defines, kept structural so neither imports the other, with the pack version added. */
export interface PackSkills {
  list(): { name: string; description: string; version: number }[];
  load(name: string): string | null;
  /** The pack a skill name resolves to, to record with the story: the version that load(name) returns the prose of. */
  version(name: string): { kind: PackKind; id: string; version: number } | null;
}

/**
 * The packs of these kinds as skills. A skill's name is its pack's id, for the latest version; "id@version" names a
 * version. Ids are unique across kinds (the build checks). load returns the prose, without the frontmatter.
 */
export function skillSource(kinds: readonly PackKind[]): PackSkills {
  const packs = GENERATED_PACKS.filter((p) => kinds.includes(p.kind)).sort(inOrder);
  const latest = packs.filter((p, i) => packs[i + 1]?.id !== p.id);
  const find = (name: string) => {
    const [id, version] = name.split("@");
    return packs.find((p) => p.id === id && (version === undefined ? latest.includes(p) : String(p.version) === version));
  };
  return {
    list: () => latest.map((p) => ({ name: p.id, description: p.description, version: p.version })),
    load: (name) => find(name)?.skill ?? null,
    version: (name) => {
      const raw = find(name);
      return raw ? { kind: raw.kind, id: raw.id, version: raw.version } : null;
    },
  };
}
