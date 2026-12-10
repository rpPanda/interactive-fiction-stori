-- The key a story's own pictures (its frontispiece) are kept and served under: a random id of its own, never the story's, so an
-- address does not give the story away. Made when the first picture of the story is drawn; the route that serves it finds the
-- story by it and lets in whoever may read the story.
alter table story add column art_token uuid unique;
