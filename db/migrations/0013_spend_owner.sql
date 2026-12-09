-- Whose key paid for model calls, and where they were made, so the site's budget counts only what the site paid.
-- key_owner: the reader id whose own key pays; null means the site's keys.
alter table model_call add column key_owner text;
alter table story add column key_owner text;
alter table story_plan_pool add column key_owner text;
alter table build_job add column key_owner text;

-- reader_id: the reader whose action caused the work, whoever's key paid, so each reader's use of the site's keys can be held to a daily share.
--   model_call: the reader whose action caused the call; story: the reader who began it; story_plan_pool: the reader who asked
--   for the title; build_job: the reader who started it. Null for work with no reader (shelf refills, first chapters of shelf
--   titles) and for rows from before this column.
alter table model_call add column reader_id text;
alter table story add column reader_id text;
alter table story_plan_pool add column reader_id text;
alter table build_job add column reader_id text;

-- site: the SPEND_SITE of the deployment that made the call; null locally and for rows copied from elsewhere.
alter table model_call add column site text;

create index model_call_site_spend_idx on model_call (site, created_at) where key_owner is null;
create index model_call_owner_spend_idx on model_call (key_owner, created_at) where key_owner is not null;
create index model_call_reader_spend_idx on model_call (reader_id, created_at) where key_owner is null;
create index story_reader_idx on story (reader_id);

-- What site-paid story work has reserved of the site's budget before it runs, shared by every process. A row is deleted
-- when its work ends; a row not deleted (a crashed process) stops counting at expires_at, which is later than any lease on story work.
create table spend_reservation (
  id uuid primary key,
  site text,
  usd numeric(10,6) not null check (usd > 0),
  reader_id text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index spend_reservation_expires_idx on spend_reservation (expires_at);
