-- The given names and surnames the book's characters carry, mined by code (world.names.set). A projection of the log,
-- rewritten with the rest of world_profile; an empty object until a world has been mined.
alter table world_profile add column names jsonb not null default '{}';
