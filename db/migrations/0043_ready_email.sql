-- A per-request, opt-in ready email. "attempting" is a durable at-most-once claim:
-- if delivery is ambiguous, a retry must not send a second message.
alter table story_plan_pool
  add column ready_notice text not null default 'none'
  check (ready_notice in ('none', 'pending', 'attempting', 'sent', 'failed', 'cancelled'));

-- Consent is for the verified address on file when the reader makes this request.
alter table story_plan_pool
  add column ready_notice_email text;
