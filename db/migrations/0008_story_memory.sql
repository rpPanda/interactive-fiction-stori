-- Memory for stories (S2). Facts live in the story's operation log; these tables are derived or evaluative.

-- Embeddings of recorded facts, for ranking them by relevance. Rebuilt from the log at any time.
create table story_fact_embedding (
  story_id uuid not null references story (id),
  fact_id text not null,
  model text not null,
  embedding vector(1536) not null,
  primary key (story_id, fact_id)
);

-- Grades of written chapters, layer by layer (code, a strict model, a lenient one). Evaluation, not story state.
create table story_grade (
  id uuid primary key,
  story_id uuid not null references story (id),
  number integer not null,
  branch text not null,
  grader text not null,
  verdict jsonb not null,
  created_at timestamptz not null default now()
);

create index story_grade_story_idx on story_grade (story_id, number, branch);
