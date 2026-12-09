-- A diesel request the owner detached from an LR must never be auto-attached again.
alter table public.mye_diesel_requests
  add column if not exists no_auto_attach boolean not null default false;
