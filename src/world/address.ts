export const WORLD_ADDRESS_LOCK = "edition-of-one:world-addresses";

export const slugWords = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");

export const baseSlug = (name: string) => slugWords(name) || "world";

export function addressFor(name: string, id: string, taken: ReadonlySet<string>): string {
  const base = baseSlug(name);
  return taken.has(base) ? `${base}-${id.replace(/-/g, "").slice(0, 8)}` : base;
}
