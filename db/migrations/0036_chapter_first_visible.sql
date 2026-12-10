-- When a chapter's first paragraph could first be read: stamped by the fenced write that first stores paragraphs for it
-- (src/story/telling/write.ts, fenced): the first stored paragraph of a chapter that streams live, the one fenced write of a chapter held
-- for the release gate. What a reader waits on is the time from their choice to this, not the time the model's first text came
-- (a held chapter's text is not visible until the gate has passed it): the first-paragraph gate reads it (src/quality/gates.ts).
-- Null for a chapter with no paragraphs yet, and for one copied from a shelf title's template, which was ready before its reader came.
alter table story_chapter add column first_visible_at timestamptz;
