-- Eligible trips for a diesel request's vehicle: no diesel, no driver payment of any kind (driver payment row,
-- payment request marked done, net paid, driver settled). Returns LR / date / DI / tonnes only — no money — so the
-- pump phone can offer a choice without loading trips. Applied to M Yantra and Kori on 2026-12-12.
create or replace function public.diesel_candidate_trips(p_truck text)
returns table(trip_id text, lr_no text, trip_date text, di_no text, qty numeric)
language sql stable security definer set search_path = public as $$
  select t.id::text, t.lr_no::text, t.date::text, t.di_no::text, t.qty::numeric
  from mye_trips t
  where replace(upper(t.truck_no),' ','') = replace(upper(coalesce(p_truck,'')),' ','')
    and coalesce(t.type,'outbound') = 'outbound'
    and coalesce(t.diesel_indent_no,'') = '' and coalesce(t.diesel_indent_no_2,'') = ''
    and coalesce(t.diesel_estimate,0) = 0 and coalesce(t.diesel_estimate_2,0) = 0
    and coalesce(t.driver_settled,false) = false
    and coalesce(t.net_paid,0) = 0
    and not exists (select 1 from mye_driver_payments p where p.trip_id = t.id and coalesce(p.amount,0) <> 0)
    and not exists (select 1 from mye_payment_requests q where q.trip_id = t.id and q.status = 'done')
  order by t.date desc, t.created_at desc
  limit 10;
$$;
revoke all on function public.diesel_candidate_trips(text) from public;
grant execute on function public.diesel_candidate_trips(text) to anon, authenticated;

-- The trip picked at confirmation (pump operator or owner); the owner's app attaches to it.
alter table public.mye_diesel_requests add column if not exists chosen_trip_id text;
