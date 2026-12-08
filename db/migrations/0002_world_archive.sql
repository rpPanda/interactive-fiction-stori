-- Archiving hides a world from the viewer. It is metadata, not world state: the log is never deleted.
alter table world add column archived_at timestamptz;
