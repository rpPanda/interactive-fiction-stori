-- How many times a reader's retry of a chapter has been admitted in the day (src/story/service.ts retryFailed), counted in one
-- statement so that no two requests pass the cap together. A chapter the release gate holds again and again fails no prose call, so
-- the count of failed calls never stopped it; this does. `retried_at` is when the day's count began.
alter table story_chapter
  add column retries integer not null default 0,
  add column retried_at timestamptz;
