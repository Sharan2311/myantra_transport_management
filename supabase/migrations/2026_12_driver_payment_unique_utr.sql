-- No duplicate payment reference in mye_driver_payments, enforced by the database.
-- One bank payment may cover many LRs: lines of ONE save (same created_by + created_at, written within
-- 10 minutes) may share a reference. The same reference on the same LR twice is always refused.
-- A bare 9+ digit number typed in Notes with a blank UTR counts as that reference.
-- App-generated DIESEL-ADJ- / RECON-ADJ- references are exempt. Existing rows are not touched.

alter table public.mye_driver_payments add column if not exists db_saved_at timestamptz;
alter table public.mye_driver_payments alter column db_saved_at set default now();

create or replace function public.mye_pay_ref(p_utr text, p_notes text) returns text
language sql immutable as $f$
  select case
    when upper(regexp_replace(coalesce(p_utr,''),'\s','','g')) ~ '^(DIESEL-ADJ-|RECON-ADJ-)' then ''
    when regexp_replace(coalesce(p_utr,''),'\s','','g') <> '' then upper(regexp_replace(p_utr,'\s','','g'))
    when regexp_replace(coalesce(p_notes,''),'\s','','g') ~ '^[0-9]{9,}$' then regexp_replace(p_notes,'\s','','g')
    else '' end
$f$;

create index if not exists idx_driver_payments_ref on public.mye_driver_payments (public.mye_pay_ref(utr, notes));

create or replace function public.mye_driver_pay_dup_utr_guard() returns trigger
language plpgsql as $f$
declare k text := public.mye_pay_ref(new.utr, new.notes); d record;
begin
  if k = '' then return new; end if;
  if tg_op = 'UPDATE' then
    if k = public.mye_pay_ref(old.utr, old.notes) and new.trip_id is not distinct from old.trip_id then return new; end if;
  else
    -- the app saves with upsert: re-saving an existing row is handled by the UPDATE branch
    if exists (select 1 from public.mye_driver_payments where id = new.id) then return new; end if;
    new.db_saved_at := now();
  end if;
  perform pg_advisory_xact_lock(hashtext('mye_pay_ref:' || k));
  select lr_no, date into d from public.mye_driver_payments p
   where public.mye_pay_ref(p.utr, p.notes) = k and p.id <> new.id
     and ( tg_op = 'UPDATE' or p.trip_id is not distinct from new.trip_id
           or not coalesce(p.created_by = new.created_by and p.created_at = new.created_at
                           and p.db_saved_at > now() - interval '10 minutes', false) )
   limit 1;
  if found then
    raise exception 'Duplicate UTR (unique reference rule): % is already recorded on LR % dated %', k, coalesce(d.lr_no::text,'-'), coalesce(d.date::text,'-')
      using errcode = '23505';
  end if;
  return new;
end
$f$;

drop trigger if exists trg_driver_pay_dup_utr on public.mye_driver_payments;
create trigger trg_driver_pay_dup_utr before insert or update on public.mye_driver_payments
  for each row execute function public.mye_driver_pay_dup_utr_guard();
