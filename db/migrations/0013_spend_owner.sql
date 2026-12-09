-- Whose key paid for model calls, and where they were made, so the site's budget counts only what the site paid.
-- key_owner: the reader id whose own key pays; null means the site's keys.
alter table model_call add column key_owner text;
alter table story add column key_owner text;
alter table story_plan_pool add column key_owner text;
alter table build_job add column key_owner text;

-- site: the SPEND_SITE of the deployment that made the call; null locally and for rows copied from elsewhere.
alter table model_call add column site text;

create index model_call_site_spend_idx on model_call (site, created_at) where key_owner is null;
create index model_call_owner_spend_idx on model_call (key_owner, created_at) where key_owner is not null;
