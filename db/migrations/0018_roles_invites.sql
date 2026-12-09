-- Three roles in place of two. reader: everyone who signs up, and the default. author: may bring in a book and build a world,
-- made only by the superadmin's invitation or promotion. superadmin: the owner (what 'admin' was). Every existing account was
-- either the owner or a plain user, so 'admin' becomes 'superadmin' and 'user' becomes 'reader'.
alter table auth_user drop constraint auth_user_role_check;
update auth_user set role = case role when 'admin' then 'superadmin' else 'reader' end;
alter table auth_user alter column role set default 'reader';
alter table auth_user add constraint auth_user_role_check check (role in ('reader', 'author', 'superadmin'));

-- An invitation to become an author, for one address. The link carries a random token; only its SHA-256 is stored, so the link
-- is shown once, when it is made, and cannot be recovered from the database. Pending, used, revoked and expired are read from
-- the columns: used_at, revoked_at, and expires_at against now().
create table author_invite (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email)),
  token_hash text not null unique,
  created_by text references auth_user (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by text references auth_user (id) on delete set null,
  revoked_at timestamptz,
  check (used_at is null or revoked_at is null)
);

create index author_invite_email_idx on author_invite (email);
