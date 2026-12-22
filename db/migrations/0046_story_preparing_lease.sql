-- A story's preparing lease: set while one request makes a paid preparation step (a first chapter's title, or the choices
-- after a chapter), so another request finds it held and makes no call. Null means nobody holds it. The holder clears it
-- when the step ends, failed or not; a lease that runs out is taken by the next request, so a holder that died does not
-- block its story forever.
alter table story add column preparing_until timestamptz;
