-- Private, bounded observations of a reader's own live edition. No account details or story content are copied here.
create table reading_milestone (
  story_id uuid not null references story (id) on delete cascade,
  kind text not null check (kind in ('started', 'page_seen', 'chosen', 'finished', 'feedback')),
  chapter integer not null check (chapter >= 0),
  created_at timestamptz not null default now(),
  elapsed_ms integer check (elapsed_ms is null or elapsed_ms between 0 and 600000),
  answer text check (answer is null or answer in ('yes', 'maybe', 'no')),
  primary key (story_id, kind, chapter),
  check (
    (kind = 'started' and chapter = 0 and elapsed_ms is null and answer is null)
    or (kind = 'page_seen' and chapter >= 1 and answer is null)
    or (kind = 'chosen' and chapter >= 1 and elapsed_ms is null and answer is null)
    or (kind = 'finished' and chapter = 0 and elapsed_ms is null and answer is null)
    or (kind = 'feedback' and chapter = 0 and elapsed_ms is null and answer is not null)
  )
);

create index reading_milestone_created_at_idx on reading_milestone (created_at);
