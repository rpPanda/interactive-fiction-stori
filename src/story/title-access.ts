import { sql } from "kysely";

/** Who is looking at a title: a reader (or nobody, signed out with no reader id), or the engine itself, which sees every title. */
export type TitleAccess = { readerId: string | null } | "engine";

/**
 * What a reader may see of the titles: a title planned from a reader's own world (reader_world_id) is that reader's alone, so it is
 * seen by the reader whose world it was planned in, wherever they have since moved it (reader_world.reader_id), and by no one else:
 * with no reader, by no one. Every look at a title on behalf of a reader says who they are here; to others a private title is as good
 * as missing.
 */
export const visibleTo = (readerId: string | null | undefined) =>
  readerId
    ? sql<boolean>`(story_plan_pool.reader_world_id is null or exists (select 1 from reader_world rw where rw.id = story_plan_pool.reader_world_id and rw.reader_id = ${readerId}))`
    : sql<boolean>`story_plan_pool.reader_world_id is null`;

