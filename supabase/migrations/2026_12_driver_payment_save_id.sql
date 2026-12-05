-- Every payment save carries its own save id. Lines may share a payment reference only when they carry the SAME
-- save id (one save), so a second save by the same login in the same minute can no longer reuse it.
-- App copies that have not refreshed yet send no save id: they keep the earlier rule (same created_by +
-- created_at), and can never join a save that has an id. Run after 2026_12_driver_payment_unique_utr.sql.

alter table public.mye_driver_payments add column if not exists save_id text;

create or replace function public.mye_driver_pay_dup_utr_guard() returns trigger
language plpgsql as $f$
declare k text := public.mye_pay_ref(new.utr, new.notes); d record; sid text := nullif(new.save_id, '');
begin
  if k = '' then
    if tg_op = 'INSERT' then new.db_saved_at := now(); end if;
    return new;
  end if;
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
           or not coalesce(
                p.db_saved_at > now() - interval '10 minutes'
                and case when sid is null and nullif(p.save_id, '') is null
                         then p.created_by = new.created_by and p.created_at = new.created_at
                         else p.save_id = sid end, false) )
   limit 1;
  if found then
    raise exception 'Duplicate UTR (unique reference rule): % is already recorded on LR % dated %', k, coalesce(d.lr_no::text,'-'), coalesce(d.date::text,'-')
      using errcode = '23505';
  end if;
  return new;
end
$f$;
