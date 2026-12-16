-- Negative net pay is covered from tafal, then pouch. The amounts taken stay visible on the trip.
-- Additive only: one new nullable column, no existing row is changed.
alter table mye_trips add column if not exists neg_cover jsonb;
