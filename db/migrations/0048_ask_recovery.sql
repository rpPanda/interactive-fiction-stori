alter table story_plan_pool add column ask_attempts integer not null default 0;
alter table story_plan_pool add column ask_failed_at timestamptz;
