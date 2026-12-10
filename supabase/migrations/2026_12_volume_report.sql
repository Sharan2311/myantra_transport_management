-- Volume & Turnover report: public read-only share link.
-- Adds ONE table (share tokens) and FOUR functions. Changes no existing table, policy or row.
-- mye_trips / mye_husk_trips are NOT opened to anyone by this migration.

create table if not exists public.mye_report_shares (
  id         uuid primary key default gen_random_uuid(),
  token      text not null unique,
  report     text not null default 'volume',
  label      text,
  created_by text,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
alter table public.mye_report_shares enable row level security;   -- no policies: no direct access for anyone
revoke all on public.mye_report_shares from public, anon, authenticated;

-- Public: summary rows only. Unknown or turned-off token => zero rows.
-- Valid token with no data in the year => one row with month = null and zeros.
create or replace function public.mye_volume_report(p_token text, p_fy int default null)
returns table (
  month text,
  cement_trips int, cement_tons numeric, cement_turnover numeric,
  kodla_tons numeric, guntur_tons numeric,
  husk_trips int, husk_tons numeric, husk_turnover numeric,
  husk_since text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_today text := to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD');
  v_fy    int;
  v_from  text;
  v_to    text;
  v_upto  text;
  v_any   boolean;
begin
  if p_token is null or length(p_token) < 32 then return; end if;
  perform 1 from public.mye_report_shares s
    where s.token = p_token and s.report = 'volume' and s.revoked_at is null;
  if not found then return; end if;

  v_fy := coalesce(p_fy,
            case when substr(v_today,6,2)::int >= 4 then substr(v_today,1,4)::int + 1 else substr(v_today,1,4)::int end);
  if v_fy < 2000 or v_fy > 2100 then return; end if;
  v_from := (v_fy - 1)::text || '-04-01';
  v_to   := v_fy::text || '-03-31';
  v_upto := least(v_to, v_today);

  return query
  with c as (
    select case
             when left(t."date",10) ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$' then left(t."date",10)
             when left(t."date",10) ~ '^(0[1-9]|[12]\d|3[01])-(0[1-9]|1[0-2])-\d{4}$'
               then substr(t."date",7,4) || '-' || substr(t."date",4,2) || '-' || left(t."date",2)
           end as d,
           coalesce(t.qty,0) as qty, coalesce(t.qty,0) * coalesce(t.fr_rate,0) as amt, coalesce(t.client,'') as client
    from public.mye_trips t
  ), cm as (
    select left(d,7) as m, count(*)::int as trips, sum(qty) as tons, sum(amt) as turnover,
           sum(qty) filter (where client ilike '%kodla%')  as kodla,
           sum(qty) filter (where client ilike '%guntur%') as guntur
    from c where d is not null and d >= v_from and d <= v_upto group by 1
  ), h as (
    select case when left(x.entry_date,10) ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$' then left(x.entry_date,10) end as d,
           coalesce(x.tons,0) as tons, coalesce(x.company_amount,0) as amt
    from public.mye_husk_trips x
  ), hm as (
    select left(d,7) as m, count(*)::int as trips, sum(tons) as tons, sum(amt) as turnover
    from h where d is not null and d >= v_from and d <= v_upto group by 1
  ), hs as (
    select min(d) as since from h where d is not null and d >= v_from and d <= v_upto
  ), rows_ as (
    select coalesce(cm.m, hm.m) as m,
           coalesce(cm.trips,0) as ct, coalesce(cm.tons,0) as cq, coalesce(cm.turnover,0) as ca,
           coalesce(cm.kodla,0) as kq, coalesce(cm.guntur,0) as gq,
           coalesce(hm.trips,0) as ht, coalesce(hm.tons,0) as hq, coalesce(hm.turnover,0) as ha
    from cm full join hm on cm.m = hm.m
  )
  select r.m, r.ct, r.cq, r.ca, r.kq, r.gq, r.ht, r.hq, r.ha, (select since from hs)
  from rows_ r
  union all
  select null::text, 0, 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0, 0::numeric, 0::numeric, null::text
  where not exists (select 1 from rows_)
  order by 1 nulls last;
end;
$$;
revoke all on function public.mye_volume_report(text, int) from public;
grant execute on function public.mye_volume_report(text, int) to anon, authenticated;

-- Link management (the app signs in client-side with the anon key, so these are anon-callable like the rest of the app;
-- "owner only" is enforced on the screen).
create or replace function public.mye_report_share_create(p_label text default null, p_by text default null)
returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into public.mye_report_shares (token, report, label, created_by)
  values (v_token, 'volume', nullif(btrim(coalesce(p_label,'')),''), nullif(btrim(coalesce(p_by,'')),''));
  return v_token;
end; $$;

create or replace function public.mye_report_share_list()
returns table (id uuid, token text, label text, created_by text, created_at timestamptz, revoked_at timestamptz)
language sql stable security definer set search_path = public, pg_temp
as $$ select s.id, s.token, s.label, s.created_by, s.created_at, s.revoked_at
      from public.mye_report_shares s where s.report = 'volume' order by s.created_at desc; $$;

create or replace function public.mye_report_share_revoke(p_id uuid)
returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update public.mye_report_shares set revoked_at = now() where id = p_id and revoked_at is null;
  return found;
end; $$;

revoke all on function public.mye_report_share_create(text, text) from public;
revoke all on function public.mye_report_share_list() from public;
revoke all on function public.mye_report_share_revoke(uuid) from public;
grant execute on function public.mye_report_share_create(text, text) to anon, authenticated;
grant execute on function public.mye_report_share_list() to anon, authenticated;
grant execute on function public.mye_report_share_revoke(uuid) to anon, authenticated;
