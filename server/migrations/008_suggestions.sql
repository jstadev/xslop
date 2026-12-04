-- The reply scan (SPEC 16): suggestions for the maintainer from a model that read the replies under one X post.
-- Adds tables only. A suggestion changes no account, no status, no score and no list: only an admin action decides.

-- One reply that the model rated as slop with a probability of at least 0.7. No install id, by design.
create table suggestions (
  id bigserial primary key,
  handle text not null check (handle ~ '^[a-z0-9_]{1,15}$'),
  x_user_id text check (x_user_id ~ '^[0-9]{1,20}$'),
  post_id text not null unique check (post_id ~ '^[0-9]{1,25}$'),
  parent_id text not null check (parent_id ~ '^[0-9]{5,25}$'),
  text text not null,
  probability real not null check (probability >= 0 and probability <= 1),
  scanned_at timestamptz not null default now(),
  dismissed_at timestamptz
);
create index suggestions_open_idx on suggestions (probability desc, id) where dismissed_at is null;

-- The last scan of each parent post, also when it kept no suggestion, so the daily job does not scan it again for 7 days.
create table scans (
  post_id text primary key check (post_id ~ '^[0-9]{5,25}$'),
  scanned_at timestamptz not null default now(),
  replies integer not null,
  kept integer not null
);
create index scans_scanned_at_idx on scans (scanned_at);
