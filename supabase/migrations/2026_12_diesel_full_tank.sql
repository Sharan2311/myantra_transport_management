-- Applied to M Yantra (dmccaowxwfsvzokawxoh) and Kori (efqpvrrmsnyeenbjjrhk) on 2026-12-18.
-- Full tank diesel requests: no amount at request time; the real amount is entered when the pump confirms.
-- Additive: every existing request becomes false. No existing row is changed.
alter table mye_diesel_requests add column if not exists full_tank boolean not null default false;
