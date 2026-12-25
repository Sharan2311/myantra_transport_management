import { isMurumDiesel } from "./diesel_material.js";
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
  if (!r || isMurumDiesel(r) || r.status !== "confirmed" || r.loanAdded || r.tripId || r.lrNo || r.noAutoAttach) return false;
  const at = parseNowTs(r.confirmedAt);
  if (at == null) return false;                       // no readable confirm time: never guess
  const age = now - at;
  return age >= -5 * 60e3 && age <= windowMs;
}

const hasDiesel = t => !!String(t.dieselIndentNo || "").trim() || !!String(t.dieselIndentNo2 || "").trim() || (+t.dieselEstimate || 0) > 0 || (+t.dieselEstimate2 || 0) > 0;

// A trip the driver has already been paid on: net paid above 0, or a payment request for it marked done.
// (Shree's payments to us are unrelated to what is owed to the driver, so they are ignored.)
const hasPayment = (t, doneReqTrips) => doneReqTrips.has(t.id) || (+t.netPaid || 0) > 0;

const byNewest = (a, b) => String(b.date || "").slice(0, 10).localeCompare(String(a.date || "").slice(0, 10))
  || (parseNowTs(b.createdAt) || 0) - (parseNowTs(a.createdAt) || 0) || String(b.id).localeCompare(String(a.id));

// Every trip this request could go to: same vehicle, outbound, no diesel, no driver payment of any kind. No date window.
// Newest first. (Trips marked "No Diesel Confirmed" stay eligible — owner decision.)
export function eligibleTrips(req, trips, driverPays, paymentRequests) {
  const paid = new Set((driverPays || []).filter(p => (+p.amount || 0) !== 0).map(p => p.tripId));
  const doneReqTrips = new Set((paymentRequests || []).filter(p => String(p.status || "").toLowerCase() === "done").map(p => p.tripId));
  const truck = normTruck(req.truckNo);
  if (!truck || isMurumDiesel(req)) return [];
  return (trips || []).filter(t =>
    normTruck(t.truckNo || t.truck) === truck && (t.type || "outbound") === "outbound" &&
    !hasDiesel(t) && !t.driverSettled && !paid.has(t.id) && !hasPayment(t, doneReqTrips)).sort(byNewest);
}

// Most recent eligible trip (kept for callers that only want one).
export function pickTripForRequest(req, trips, driverPays, paymentRequests) {
  return eligibleTrips(req, trips, driverPays, paymentRequests)[0] || null;
}

// Net pay if this diesel went on the trip — the same formula the trip save uses for the excess-diesel wallet debit.
export function netAfterDiesel(trip, dieselAmount) {
  return (+trip.qty || 0) * (+trip.givenRate || 0) - (+trip.tafal || 0) - (+trip.advance || 0) - (+dieselAmount || 0)
    - (+trip.shortageRecovery || 0) - (+trip.loanRecovery || 0);
}

// Employee whose wallet is debited for excess diesel: cash employee first, else the assigned employee.
export function walletEmpIdOf(trip) {
  const c = trip?.cashEmpId;
  return c && c !== "__none__" ? c : (trip?.assignedEmpId || "");
}

// Trips that can be offered for this request regardless of its state: eligible, and — when the diesel would make net
// negative — with an employee whose wallet can be debited. `blocked` are eligible trips left out for lack of an employee.
export function offerableTrips(req, { trips, driverPays, paymentRequests }) {
  const amount = +req.amount || 0;
  const all = eligibleTrips(req, trips, driverPays, paymentRequests);
  const candidates = all.filter(t => netAfterDiesel(t, amount) >= 0 || !!walletEmpIdOf(t));
  return { candidates, blocked: all.filter(t => !candidates.includes(t)) };
}

// What to do with a request: attach / choose / none / skip.
//   attach — one eligible trip (or the trip someone chose, still eligible)
//   choose — two or more eligible trips, or the chosen trip is no longer eligible: a person must pick
//   none   — no eligible trip: the request stays confirmed and unattached
//   skip   — not a plain confirmed, unattached request
// A trip whose net would go negative with diesel, and that has no employee to debit, is not offered.
export function decideAttach(req, { trips, driverPays, paymentRequests }) {
  if (!req || isMurumDiesel(req) || req.status !== "confirmed" || req.loanAdded || req.tripId || req.lrNo || req.noAutoAttach) return { action: "skip", candidates: [] };
  const { candidates, blocked } = offerableTrips(req, { trips, driverPays, paymentRequests });
  if (req.chosenTripId) {
    const c = candidates.find(t => t.id === req.chosenTripId);
    return c ? { action: "attach", trip: c, candidates, blocked } : { action: "choose", candidates, blocked, reason: "chosen trip is no longer eligible" };
  }
  if (candidates.length === 1) return { action: "attach", trip: candidates[0], candidates, blocked };
  if (candidates.length > 1) return { action: "choose", candidates, blocked };
  return blocked.length ? { action: "choose", candidates, blocked, reason: "no employee to debit for excess diesel" } : { action: "none", candidates, blocked };
}

// What to save: the request (attached to the trip), the trip (amount = diesel + cash, as the trip-save attach uses),
// and — when the diesel makes net pay negative — the excess-diesel wallet debit the normal trip save writes.
export function attachPatch(req, trip, opts = {}) {
  const amount = Number(req.amount || 0);
  const net = netAfterDiesel(trip, amount), empId = walletEmpIdOf(trip);
  const xd = net < 0 && empId ? {
    id: "XD-" + trip.id, empId, amount: Math.abs(net), date: trip.date || opts.today || "",
    note: `Excess diesel — LR ${trip.lrNo || "—"} · ${trip.truckNo || trip.truck || ""}`, type: "excess_diesel", ref: trip.lrNo || "",
    lrNo: trip.lrNo || "", tripId: trip.id, createdBy: opts.by || "system", createdAt: opts.createdAt || "",
  } : null;
  return {
    updReq: { ...req, status: "attached", tripId: trip.id, lrNo: trip.lrNo || "" },
    updTrip: { ...trip, dieselEstimate: amount, dieselEstimate2: 0, dieselIndentNo: String(req.indentNo), dieselIndentLocked: true },
    xd,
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
  return { ok: true, updReq: { ...req, status: "confirmed", tripId: "", lrNo: "", noAutoAttach: true, chosenTripId: "" }, updTrip };
}
