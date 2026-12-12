// Attach a just-confirmed diesel request to the same vehicle's latest trip that has no diesel and no payment.
// Pure functions — no React, no database. Tested in scripts/diesel_autoattach.test.mjs

export const AUTO_ATTACH_WINDOW_MS = 24 * 3600 * 1000;
const normTruck = s => String(s || "").replace(/\s+/g, "").toUpperCase();

// nowTs() text: "9/12/26, 2:00 pm" (day first, en-IN). Returns epoch ms (local time) or null.
export function parseNowTs(s) {
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}):(\d{2})\s*(am|pm)\s*$/i.exec(String(s ?? ""));
  if (!m) return null;
  let [, d, mo, y, h, mi, ap] = m; y = +y < 100 ? 2000 + +y : +y; h = +h % 12; if (/pm/i.test(ap)) h += 12;
  return new Date(y, +mo - 1, +d, h, +mi).getTime();
}

// A request the check may act on: confirmed, on no LR, not loan-added, not opted out by a detach, confirmed in the last 24h.
export function isFreshConfirmed(r, now = Date.now(), windowMs = AUTO_ATTACH_WINDOW_MS) {
  if (!r || r.status !== "confirmed" || r.loanAdded || r.tripId || r.lrNo || r.noAutoAttach) return false;
  const at = parseNowTs(r.confirmedAt);
  if (at == null) return false;                       // no readable confirm time: never guess
  const age = now - at;
  return age >= -5 * 60e3 && age <= windowMs;
}

const hasDiesel = t => !!String(t.dieselIndentNo || "").trim() || !!String(t.dieselIndentNo2 || "").trim() || (+t.dieselEstimate || 0) > 0 || (+t.dieselEstimate2 || 0) > 0;

// A trip that already carries any payment: Shree has paid it (status, amount or a paid DI line), the driver has been
// paid (net paid), or a payment request for it is marked done.
const hasPayment = (t, doneReqTrips) =>
  doneReqTrips.has(t.id) ||
  (+t.netPaid || 0) > 0 || (+t.paidAmount || 0) > 0 ||
  /^(paid|partially_paid)$/i.test(String(t.shreeStatus || "").trim()) || /^(paid|partial)/i.test(String(t.paymentStatus || "").trim()) ||
  (t.diLines || []).some(l => l && (l.paid === true || (+l.paidAmount || 0) > 0));

// Most recent trip (by date, then created time) of the request's vehicle with no diesel and no payment of any kind.
export function pickTripForRequest(req, trips, driverPays, paymentRequests) {
  const paid = new Set((driverPays || []).filter(p => (+p.amount || 0) !== 0).map(p => p.tripId));
  const doneReqTrips = new Set((paymentRequests || []).filter(p => String(p.status || "").toLowerCase() === "done").map(p => p.tripId));
  const truck = normTruck(req.truckNo);
  if (!truck) return null;
  const list = (trips || []).filter(t =>
    normTruck(t.truckNo || t.truck) === truck && (t.type || "outbound") === "outbound" &&
    !hasDiesel(t) && !t.driverSettled && !paid.has(t.id) && !hasPayment(t, doneReqTrips));
  list.sort((a, b) => String(b.date || "").slice(0, 10).localeCompare(String(a.date || "").slice(0, 10))
    || (parseNowTs(b.createdAt) || 0) - (parseNowTs(a.createdAt) || 0) || String(b.id).localeCompare(String(a.id)));
  return list[0] || null;
}

// What to save: the request (attached to the trip) and the trip (amount = diesel + cash, as the trip-save attach uses).
export function attachPatch(req, trip) {
  return {
    updReq: { ...req, status: "attached", tripId: trip.id, lrNo: trip.lrNo || "" },
    updTrip: { ...trip, dieselEstimate: Number(req.amount || 0), dieselEstimate2: 0, dieselIndentNo: String(req.indentNo), dieselIndentLocked: true },
  };
}

// Owner detach: request back to "confirmed" and marked never-auto-attach; the trip loses only that indent's portion.
export function detachPatch(req, trip) {
  const no = String(req.indentNo);
  const slot1 = String(trip.dieselIndentNo || "").trim() === no, slot2 = String(trip.dieselIndentNo2 || "").trim() === no;
  if (!slot1 && !slot2) return { ok: false, error: `Indent #${no} is not attached to LR ${trip.lrNo || trip.truckNo}.` };
  const est2 = +trip.dieselEstimate2 || 0;
  const updTrip = slot2
    ? { ...trip, dieselIndentNo2: "", dieselEstimate2: 0, dieselEstimate: Math.max(0, (+trip.dieselEstimate || 0) - est2), dieselIndentLocked: !!String(trip.dieselIndentNo || "").trim() }
    : { ...trip, dieselIndentNo: "", dieselEstimate: est2, dieselIndentLocked: !!String(trip.dieselIndentNo2 || "").trim() };
  return { ok: true, updReq: { ...req, status: "confirmed", tripId: "", lrNo: "", noAutoAttach: true }, updTrip };
}
