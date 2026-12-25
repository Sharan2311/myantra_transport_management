-- ═══════════════════════════════════════════════════════════════════════════
-- Murum module. APPLIED 25 Dec 2026 to M Yantra (dmccaowxwfsvzokawxoh) and Kori (efqpvrrmsnyeenbjjrhk).
-- Apply to BOTH projects: M Yantra (dmccaowxwfsvzokawxoh) and Kori (efqpvrrmsnyeenbjjrhk).
--
-- 1. NEW tables only (mye_murum_*), same access convention as the Husk tables.
-- 2. ONE new nullable column on mye_diesel_requests: material (no default, so no existing row is touched;
--    NULL is read as 'cement' everywhere).
-- 3. Four existing functions are replaced so that murum diesel (several trips per fill, no LR) is not refused
--    by the cement rules, and murum payments take part in the one-UTR-once check. Cement behaviour is unchanged:
--    the new conditions only matter when material = 'murum'.
-- Existing data is never changed. Idempotent.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. Tables ───────────────────────────────────────────────────────────────
create table if not exists mye_murum_companies (
  id text primary key, name text not null, contact text default '', active boolean default true,
  ts bigint default 0, created_by text default '', created_at text default ''
);
create table if not exists mye_murum_contracts (          -- one supply contract, e.g. 25,000 MT
  id text primary key, company_id text not null, name text not null, destination text default '',
  total_tons numeric default 0, active boolean default true,
  ts bigint default 0, created_by text default '', created_at text default ''
);
create table if not exists mye_murum_payees (             -- landowner, loading contractor, royalty (government) ...
  id text primary key, name text not null, phone text default '', active boolean default true,
  ts bigint default 0, created_by text default '', created_at text default ''
);
create table if not exists mye_murum_sources (            -- loading point; its payees can differ from source to source
  id text primary key, name text not null,
  material_payee_id text default '', loading_payee_id text default '', royalty_payee_id text default '',
  active boolean default true, ts bigint default 0, created_by text default '', created_at text default ''
);
create table if not exists mye_murum_owners (
  id text primary key, name text not null, phone text default '', active boolean default true,
  ts bigint default 0, created_by text default '', created_at text default ''
);
create table if not exists mye_murum_vehicles (
  id text primary key, truck_no text not null, owner_id text default '',
  ts bigint default 0, created_by text default '', created_at text default ''
);
create unique index if not exists mye_murum_vehicles_truck_uq on mye_murum_vehicles (upper(regexp_replace(truck_no, '\s', '', 'g')));
create table if not exists mye_murum_vehicle_owners (     -- owner history of a vehicle
  id text primary key, vehicle_id text not null, owner_id text not null,
  from_date text default '', to_date text default '', ts bigint default 0, created_by text default ''
);

-- Rates are PER MT, dated, never overwritten. The rate for a trip is the row with the latest effective_from on or before the trip date.
--   company, owner  -> scoped by contract_id        material, loading, royalty -> scoped by source_id
create table if not exists mye_murum_rates (
  id text primary key,
  kind text not null check (kind in ('company','owner','material','loading','royalty')),
  contract_id text default '', source_id text default '',
  rate numeric not null default 0, effective_from text not null,
  ts bigint default 0, created_by text default '', created_at text default ''
);

-- One row per delivery. Rates, amounts and payees are saved on the row, so later rate changes never alter it.
create table if not exists mye_murum_trips (
  id text primary key,
  entry_date text not null,
  contract_id text not null, company_id text not null, source_id text default '',
  vehicle_id text not null, truck_no text default '', owner_id text default '',
  tons numeric default 0,                                   -- destination weighment tons
  slip_no text default '', slip_image_path text default '',
  company_rate numeric default 0, owner_rate numeric default 0, material_rate numeric default 0, loading_rate numeric default 0, royalty_rate numeric default 0,
  company_amount numeric default 0, owner_amount numeric default 0, material_amount numeric default 0, loading_amount numeric default 0, royalty_amount numeric default 0,
  material_payee_id text default '', loading_payee_id text default '', royalty_payee_id text default '',
  invoice_id text default '',
  note text default '',
  entered_by text default '', entered_at text default '', edited_by text default '', edited_at text default '',
  ts bigint default 0
);
create index if not exists mye_murum_trips_date_idx on mye_murum_trips (entry_date);
create index if not exists mye_murum_trips_vehicle_idx on mye_murum_trips (vehicle_id);
create index if not exists mye_murum_trips_company_idx on mye_murum_trips (company_id);

-- Every payment in or out of the murum business.
--   owner_paid       : M Yantra paid a vehicle owner          owner_returned : the owner / vehicle paid M Yantra back
--   payee_paid       : M Yantra paid a payee (head = material | loading | royalty)
--   company_received : a company paid M Yantra (amount + optional deduction)
create table if not exists mye_murum_payments (
  id text primary key,
  kind text not null check (kind in ('owner_paid','owner_returned','payee_paid','company_received')),
  date text not null,
  company_id text default '', owner_id text default '', vehicle_id text default '', payee_id text default '', head text default '',
  amount numeric default 0, deduction numeric default 0, deduction_reason text default '',
  mode text default '', reference text default '', note text default '', image_path text default '',
  created_by text default '', created_at text default '', ts bigint default 0
);
create index if not exists mye_murum_payments_date_idx on mye_murum_payments (date);
create unique index if not exists mye_murum_payments_reference_uq on mye_murum_payments (upper(reference)) where coalesce(reference,'') <> '';

-- A payment pinned to specific trips (e.g. paid against these three trips).
create table if not exists mye_murum_payment_allocs (
  id text primary key, payment_id text not null, trip_id text not null, amount numeric default 0,
  ts bigint default 0, created_by text default ''
);
create index if not exists mye_murum_allocs_trip_idx on mye_murum_payment_allocs (trip_id);

-- One diesel fill attached to several trips. No amount is stored: the app splits the fill (diesel + cash) across the attached trips
-- by tons, so the shares always add up to exactly the fill and can never go above it. Display only, no balance changes.
create table if not exists mye_murum_diesel_trips (
  id text primary key, request_id text not null, trip_id text not null,
  ts bigint default 0, created_by text default ''
);
create unique index if not exists mye_murum_diesel_trips_uq on mye_murum_diesel_trips (request_id, trip_id);
create index if not exists mye_murum_diesel_trips_trip_idx on mye_murum_diesel_trips (trip_id);

create or replace function public.mye_murum_diesel_trip_guard() returns trigger language plpgsql as $f$
declare r record; t record;
begin
  select material, status, truck_no, coalesce(confirmed_amount,0) as amt into r from public.mye_diesel_requests where id = new.request_id;
  if not found then raise exception 'Diesel request not found'; end if;
  select truck_no into t from public.mye_murum_trips where id = new.trip_id;
  if not found then raise exception 'Murum trip not found'; end if;
  if lower(coalesce(r.material,'')) <> 'murum' then raise exception 'Only a murum diesel request can be attached to murum trips'; end if;
  if r.status <> 'confirmed' or r.amt <= 0 then raise exception 'Only a confirmed diesel request with its amount can be attached'; end if;
  if upper(regexp_replace(coalesce(r.truck_no,''), '[^A-Za-z0-9]', '', 'g')) <> upper(regexp_replace(coalesce(t.truck_no,''), '[^A-Za-z0-9]', '', 'g')) then
    raise exception 'The trip and the diesel request must be for the same vehicle';
  end if;
  return new;
end $f$;
drop trigger if exists mye_murum_diesel_trip_guard on public.mye_murum_diesel_trips;
create trigger mye_murum_diesel_trip_guard before insert or update on public.mye_murum_diesel_trips
  for each row execute function public.mye_murum_diesel_trip_guard();

-- Invoices raised on a company (scanned); trips point to one through mye_murum_trips.invoice_id.
create table if not exists mye_murum_invoices (
  id text primary key, company_id text not null, contract_id text default '',
  invoice_no text not null, invoice_date text default '', amount numeric default 0, tons numeric default 0,
  image_path text default '', note text default '',
  ts bigint default 0, created_by text default '', created_at text default ''
);
create unique index if not exists mye_murum_invoices_no_uq on mye_murum_invoices (company_id, upper(invoice_no));

create table if not exists mye_murum_openings (           -- starting position; party_type = owner | vehicle | company | material | loading | royalty
  id text primary key, party_type text not null, party_id text not null,
  amount numeric default 0, as_of text not null, note text default '',
  created_by text default '', ts bigint default 0
);
create table if not exists mye_murum_changelog (
  id text primary key, ts bigint default 0, at text default '', by text default '',
  table_name text default '', record_id text default '', action text default '',
  before jsonb, after jsonb
);

do $$
declare t text;
begin
  foreach t in array array[
    'mye_murum_companies','mye_murum_contracts','mye_murum_payees','mye_murum_sources','mye_murum_owners','mye_murum_vehicles',
    'mye_murum_vehicle_owners','mye_murum_rates','mye_murum_trips','mye_murum_payments','mye_murum_payment_allocs','mye_murum_diesel_trips',
    'mye_murum_invoices','mye_murum_openings','mye_murum_changelog'
  ] loop
    execute format('alter table %I enable row level security', t);
    if not exists (select 1 from pg_policies where policyname = 'anon_all_' || t) then
      execute format('create policy %I on %I for all using (true) with check (true)', 'anon_all_' || t, t);
    end if;
  end loop;
end $$;

-- ── 2. Diesel requests: which material the fill is for ──────────────────────
-- Nullable, no default: existing rows stay exactly as they are (NULL = cement). The app writes 'cement' or 'murum' on new rows.
alter table public.mye_diesel_requests add column if not exists material text;

-- ── 3. Diesel rules: murum is exempt, cement behaves exactly as before ──────
-- One OPEN request per vehicle at a time still holds, but cement and murum are counted separately.
create or replace function public.mye_diesel_open_block() returns trigger language plpgsql as $f$
declare hit record;
begin
  if exists (select 1 from mye_diesel_requests where id = new.id) then return new; end if;
  if new.status = 'open' then
    select indent_no into hit from mye_diesel_requests
     where status = 'open' and id <> new.id
       and upper(regexp_replace(truck_no, '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(new.truck_no, '[^A-Za-z0-9]', '', 'g'))
       and (coalesce(material, 'cement') = 'murum') = (coalesce(new.material, 'cement') = 'murum')
     limit 1;
    if found then
      raise exception 'This vehicle already has an open diesel request: Indent #%. Edit that request, or ask the owner to delete it, then create a new one.', hit.indent_no;
    end if;
  end if;
  return new;
end $f$;

-- A confirmed request waiting for an LR blocks a new cement request. A murum request never waits for an LR (one fill covers
-- several trips), so it neither is blocked by, nor blocks, this rule.
create or replace function public.mye_diesel_confirmed_block() returns trigger language plpgsql as $f$
declare hit int;
begin
  if coalesce(new.status, 'open') <> 'open' then return new; end if;
  if coalesce(new.material, 'cement') = 'murum' then return new; end if;
  if exists (select 1 from public.mye_diesel_requests where id = new.id) then return new; end if;
  select indent_no into hit from public.mye_diesel_requests
   where status = 'confirmed' and coalesce(loan_added, false) = false and coalesce(material, 'cement') <> 'murum'
     and upper(regexp_replace(coalesce(truck_no,''), '\s', '', 'g')) = upper(regexp_replace(coalesce(new.truck_no,''), '\s', '', 'g'))
   limit 1;
  if found then
    raise exception 'Either delete existing confirmed diesel request or attach LR to it for creating new diesel request (confirmed Indent #%)', hit using errcode = '23514';
  end if;
  return new;
end $f$;

create or replace function public.mye_diesel_one_confirmed() returns trigger language plpgsql as $f$
begin
  if new.status = 'open' and coalesce(new.material, 'cement') <> 'murum' and exists (
    select 1 from mye_diesel_requests r
    where r.status = 'confirmed' and r.loan_added is not true and r.id <> new.id and coalesce(r.material, 'cement') <> 'murum'
      and upper(regexp_replace(r.truck_no, '\s', '', 'g')) = upper(regexp_replace(new.truck_no, '\s', '', 'g'))
  ) then
    raise exception 'Either delete existing confirmed diesel request or attach LR to it for creating new diesel request';
  end if;
  return new;
end $f$;

-- ── 4. One bank reference (UTR) once: murum payments join the existing check ─
-- Same function as today with two additions: the murum payments table, and its column name ('reference').
create or replace function public.mye_utr_cross_guard() returns trigger language plpgsql as $f$
declare
  col text := case when tg_table_name in ('mye_husk_payments','mye_husk_loans','mye_murum_payments') then 'reference' else 'utr' end;
  k text; hit text; src record;
begin
  k := public.mye_utr_key(to_jsonb(new) ->> col);
  if k is null or k ~ '^(DIESEL-ADJ-|RECON-ADJ-)' then return new; end if;
  if tg_op = 'UPDATE' and public.mye_utr_key(to_jsonb(old) ->> col) is not distinct from k then return new; end if;
  for src in
    select * from (values
      ('mye_driver_payments','utr','Driver payment'),
      ('mye_pump_payments','utr','Pump payment'),
      ('mye_expenses','utr','Expense'),
      ('mye_gypsum_payments','utr','Gypsum payment'),
      ('mye_cash_transfers','utr','Wallet entry'),
      ('mye_husk_payments','reference','Husk payment'),
      ('mye_husk_loans','reference','Husk loan'),
      ('mye_murum_payments','reference','Murum payment')
    ) v(tbl, c, label)
  loop
    continue when src.tbl = tg_table_name and tg_table_name not in ('mye_pump_payments','mye_expenses');
    execute format(
      'select concat_ws('', '', nullif(%L || '' '' || coalesce(j->>''lr_no'',''''),%L || '' ''), j->>''truck_no'', j->>''label'', j->>''driver_name'',
          case when j->>''amount'' is not null then ''Rs '' || (j->>''amount'') end, coalesce(j->>''date'', left(j->>''paid_at'',10)))
         from (select to_jsonb(t) j from public.%I t
        where upper(regexp_replace(coalesce(t.%I,''''), ''\s'', '''', ''g'')) = $1
          and ($2 <> %L or t.id::text <> $3) limit 1) z',
      'LR', 'LR ', src.tbl, src.c, tg_table_name)
      into hit using k, tg_table_name, new.id::text;
    if hit is not null then
      raise exception 'Duplicate UTR %: already used in % - %', k, src.label, hit using errcode = '23505';
    end if;
  end loop;
  return new;
end $f$;

drop trigger if exists mye_utr_cross_guard on public.mye_murum_payments;
create trigger mye_utr_cross_guard before insert or update on public.mye_murum_payments
  for each row execute function public.mye_utr_cross_guard();
