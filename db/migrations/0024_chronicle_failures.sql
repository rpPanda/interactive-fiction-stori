-- How many times the chronicle of the chapters a story has yet to put in its reader's world (the range after chronicled_through) has
-- failed: a failure that is not recorded as a model call (a request over its input cap, a call that timed out before a model was
-- reached) must still be counted, or polling would try it for ever. Back to 0 whenever the range is done or passed over.
alter table story add column chronicle_failures integer not null default 0 check (chronicle_failures >= 0);
