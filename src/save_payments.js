// Saving driver payments (owner, Dec 2026).
//  • Every save carries its own save id. The database lets several LRs share one reference only inside ONE save id.
//  • All lines of a save go to the database in one statement: all are accepted or none is.
//  • The app acts on a payment (show it, settle the trip, close requests, record the advice) only AFTER the database
//    has accepted it. A refused or failed save changes nothing.

export const newSaveId = () => {
  try { if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID(); } catch (_) {}
  return "S" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12);
};

const signature = (lines) => JSON.stringify((lines || []).map((l) => [l.tripId, +l.amount, l.utr || "", l.date || "", l.paidTo || "", l.notes || ""]));

// pending = the previous attempt that could not be confirmed. The same entry tried again keeps the same row ids and
// save id, so if the first try did reach the database it is written over, not paid a second time.
export const buildSave = (lines, meta, pending = null, makeId = newSaveId) => {
  const sig = signature(lines);
  if (pending && pending.sig === sig) return pending;
  const saveId = makeId();
  return { sig, saveId, rows: lines.map((l) => ({ ...l, paidTo: l.paidTo || "", ...meta, saveId })) };
};

// True when the rows of an unconfirmed attempt have since appeared from the database: it had been saved after all.
export const savedAfterAll = (attempt, pending, payments) =>
  !!attempt && attempt === pending && attempt.rows.every((r) => (payments || []).some((p) => p.id === r.id));

export const isDupRefusal = (e) => !!e && (e.code === "23505" || /unique|duplicate/i.test(e.message || ""));

// -> { ok:true, applyError? } | { ok:false, reason:"duplicate" | "failed", message }
export const saveThenApply = async ({ rows, saveBatch, apply }) => {
  try { await saveBatch(rows); }
  catch (e) { return { ok: false, reason: isDupRefusal(e) ? "duplicate" : "failed", message: (e && e.message) || String(e) }; }
  try { apply && apply(rows); }
  catch (e) { return { ok: true, applyError: (e && e.message) || String(e) }; }
  return { ok: true };
};
