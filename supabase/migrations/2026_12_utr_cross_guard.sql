-- One bank reference (UTR) may be recorded once across the outgoing-payment tables, and the error says where.
-- Same-table repeats stay allowed where they are legitimate (one transfer covering several LRs in driver payments,
-- one GST release over many rows); pump payments and expenses also refuse a repeat inside the same table.
-- Shree incoming tables are not guarded (one Shree UTR pays many LRs). DIESEL-ADJ-/RECON-ADJ- are exempt.
-- Existing rows are never touched; the check runs only on INSERT, or UPDATE that changes the reference.
create or replace function public.mye_utr_key(v text) returns text language sql immutable as $$
  select nullif(upper(regexp_replace(coalesce(v,''), '\s', '', 'g')), '')
$$;

create or replace function public.mye_utr_cross_guard() returns trigger language plpgsql as $$
declare
  col text := case when tg_table_name in ('mye_husk_payments','mye_husk_loans') then 'reference' else 'utr' end;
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
      ('mye_husk_loans','reference','Husk loan')
    ) v(tbl, c, label)
  loop
    -- same table: only pump payments and expenses refuse a repeat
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
end $$;

do $$ declare t text; begin
  foreach t in array array['mye_driver_payments','mye_pump_payments','mye_expenses','mye_gypsum_payments','mye_cash_transfers','mye_husk_payments','mye_husk_loans']
  loop
    execute format('drop trigger if exists mye_utr_cross_guard on public.%I', t);
    execute format('create trigger mye_utr_cross_guard before insert or update on public.%I for each row execute function public.mye_utr_cross_guard()', t);
  end loop;
end $$;
-- Applied to M Yantra and Kori on 2026-12-16 (migrations utr_cross_guard + utr_cross_guard_readable_message).
