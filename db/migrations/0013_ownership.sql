-- Who a world and a book belong to. NULL means nobody: only an admin sees it (the owner's own worlds, until
-- npm run auth:grant -- <email> admin assigns them). A user deleted from auth_user leaves their rows behind, ownerless.
alter table world add column owner_id text references auth_user (id) on delete set null;
alter table work add column owner_id text references auth_user (id) on delete set null;

create index world_owner_idx on world (owner_id);
create index work_owner_idx on work (owner_id);

-- The same file brought in twice is one book per owner, not one for the whole site: two people may hold the same file,
-- and neither learns the other has it. Rows with no owner are not constrained (NULLs differ), as before.
create unique index work_owner_file_idx on work (owner_id, file_sha256);
