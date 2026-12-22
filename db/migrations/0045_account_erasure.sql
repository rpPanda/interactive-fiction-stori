-- Account erasure keeps structured rights and moderation evidence, but its actor columns must accept anonymous markers after
-- the account row is gone. These are text columns already; the rights-confirmation pair check and generation triggers stay active.
set local lock_timeout = '3s';

alter table work drop constraint work_rights_confirmed_by_fkey;
alter table moderation_action drop constraint moderation_action_actor_id_fkey;
alter table author_invite
  drop constraint author_invite_created_by_fkey,
  drop constraint author_invite_used_by_fkey;
alter table report
  drop constraint report_reporter_id_fkey,
  drop constraint report_resolved_by_fkey;
alter table story drop constraint story_removed_by_fkey;
alter table world drop constraint world_removed_by_fkey;

-- Keep cost and accounting fields; only text-bearing model-call fields are subject to this retention scrub.
update model_call
set request = '{}'::jsonb,
    raw_output = null,
    parsed = null
where created_at < now() - interval '90 days'
  and (request is distinct from '{}'::jsonb or raw_output is not null or parsed is not null);
