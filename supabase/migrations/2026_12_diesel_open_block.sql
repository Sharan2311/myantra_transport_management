-- Applied to M Yantra (dmccaowxwfsvzokawxoh) and Kori (efqpvrrmsnyeenbjjrhk) on 2026-12-16.
-- One vehicle, one OPEN diesel request at a time. A re-save of an existing id is not a new request. No existing rows are touched.
create or replace function mye_diesel_open_block() returns trigger language plpgsql as $$
declare hit record;
begin
  if exists (select 1 from mye_diesel_requests where id = new.id) then return new; end if;
  if new.status = 'open' then
    select indent_no into hit from mye_diesel_requests
     where status = 'open' and id <> new.id
       and upper(regexp_replace(truck_no, '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(new.truck_no, '[^A-Za-z0-9]', '', 'g'))
     limit 1;
    if found then
      raise exception 'This vehicle already has an open diesel request: Indent #%. Edit that request, or ask the owner to delete it, then create a new one.', hit.indent_no;
    end if;
  end if;
  return new;
end $$;

create trigger mye_diesel_open_block_trg before insert on mye_diesel_requests
for each row execute function mye_diesel_open_block();
