-- Where a chapter stands at the release gate (src/story/telling/write.ts). A chapter written ahead of its reader in a story begun
-- with the output check is `held`: nothing of it is stored until the gate (the contradiction check and its repair, then the output
-- check) has passed it, so a failed or safety-held draft leaves no paragraph behind, and a retry, even one the reader waits on,
-- goes through the gate again. `released` is a chapter the gate passed. Null is a chapter that streams live, as every chapter
-- written before the gate did. Kept apart from `error`, which says only that a writer failed.
alter table story_chapter add column gate text check (gate in ('held', 'released'));
