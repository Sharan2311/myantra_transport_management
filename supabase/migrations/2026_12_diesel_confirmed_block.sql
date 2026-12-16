-- A NEW open diesel request is refused while a confirmed one (no LR attached, not added to the loan) exists for the same vehicle —
-- the same rule the app enforces, now also in the database so no device or old app version can get around it.
-- Only brand-new "open" rows are checked: updates, re-saves of an existing id, and requests created already "confirmed"
-- (from a pump statement) are untouched. Existing rows are never changed.
create or replace function public.mye_diesel_confirmed_block() returns trigger language plpgsql as $$
declare hit int;
begin
  if coalesce(new.status, 'open') <> 'open' then return new; end if;
  if exists (select 1 from public.mye_diesel_requests where id = new.id) then return new; end if;   -- an upsert of an existing request
  select indent_no into hit from public.mye_diesel_requests
   where status = 'confirmed' and coalesce(loan_added, false) = false
     and upper(regexp_replace(coalesce(truck_no,''), '\s', '', 'g')) = upper(regexp_replace(coalesce(new.truck_no,''), '\s', '', 'g'))
   limit 1;
  if found then
    raise exception 'Either delete existing confirmed diesel request or attach LR to it for creating new diesel request (confirmed Indent #%)', hit using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists mye_diesel_confirmed_block on public.mye_diesel_requests;
create trigger mye_diesel_confirmed_block before insert on public.mye_diesel_requests for each row execute function public.mye_diesel_confirmed_block();
