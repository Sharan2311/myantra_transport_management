-- Murum trips: remember which rates were not decided yet when the trip was entered (e.g. royalty "tbd").
-- APPLIED 25 Dec 2026 to M Yantra (dmccaowxwfsvzokawxoh) and Kori (efqpvrrmsnyeenbjjrhk).
-- A comma list of rate kinds ('royalty', 'owner,loading' ...). Empty = fully priced. The app's Re-price action fills them in later
-- for flagged trips only. New column on a table that was created today and holds no rows; no existing data is touched.
alter table public.mye_murum_trips add column if not exists rates_missing text default '';
