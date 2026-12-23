import { GENRES, LENGTHS, type Genre, type Length } from "@/lib/catalogue";
import type { Title } from "@/src/story/titles";

export type ShelfFilterTitle = Pick<Title, "title" | "genre" | "length"> & {
  world: Pick<Title["world"], "name" | "slug">;
};

export type ShelfFilterState = {
  q: string;
  genre: Genre | "";
  length: Length | "";
  world: string;
};

export type ShelfFilterParams = Readonly<Record<string, string | string[] | undefined>>;

const valueOf = (value: string | string[] | undefined) => (typeof value === "string" ? value : "");

export const genreFilterOptions = (Object.keys(GENRES) as Genre[]).map((value) => ({
  value,
  label: GENRES[value].label,
}));

export const lengthFilterOptions = (Object.keys(LENGTHS) as Length[]).map((value) => ({
  value,
  label: LENGTHS[value].label,
}));

/** Read only the supported filter values, using worlds that are actually on this shelf. */
export function shelfFilterState(titles: readonly ShelfFilterTitle[], params: ShelfFilterParams): ShelfFilterState {
  const q = valueOf(params.q).trim().slice(0, 100);
  const genre = valueOf(params.genre);
  const length = valueOf(params.length);
  const world = valueOf(params.world);
  const worlds = new Set(titles.map((title) => title.world.slug));

  return {
    q,
    genre: Object.keys(GENRES).includes(genre) ? (genre as Genre) : "",
    length: Object.keys(LENGTHS).includes(length) ? (length as Length) : "",
    world: worlds.has(world) ? world : "",
  };
}

/** Match a title's title, world, and selected catalogue values without changing the shelf. */
export function filterShelfTitles<T extends ShelfFilterTitle>(titles: readonly T[], filters: ShelfFilterState): T[] {
  const query = filters.q.toLowerCase();
  return titles.filter((title) => {
    const matchesQuery =
      !query || title.title.toLowerCase().includes(query) || title.world.name.toLowerCase().includes(query);
    return (
      matchesQuery &&
      (!filters.genre || title.genre === filters.genre) &&
      (!filters.length || title.length === filters.length) &&
      (!filters.world || title.world.slug === filters.world)
    );
  });
}
