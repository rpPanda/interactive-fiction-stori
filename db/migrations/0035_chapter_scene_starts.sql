-- Where each scene of a chapter written in scenes begins (src/story/telling/write.ts): the index of its first paragraph, kept in the
-- one fenced write that stores the paragraphs. A scene break between scenes is also a paragraph, for the page, but where a scene
-- begins is the writer's code's and never read back from the text, so a form's heading or any mark in what the model wrote cannot move it,
-- and a writer that resumes a chapter keeps every paragraph stored and goes on after them. Null for every chapter not written in scenes.
alter table story_chapter add column scene_starts jsonb;
