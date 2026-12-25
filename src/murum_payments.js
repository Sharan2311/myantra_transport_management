// ─── murum_payments.js — checks and plans for Murum payments and company invoices (pure; tested by scripts/murum_payments.test.mjs) ───
import { num, r2 } from "./murum_logic.js";

const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const normRef = s => String(s || "").replace(/\s+/g, "").toUpperCase();
const HEADS = ["material", "loading", "royalty"];
export const PAYMENT_KINDS = ["owner_paid", "owner_returned", "payee_paid", "company_received"];
const OWNER_KINDS = ["owner_paid", "owner_returned"];

// Vehicles an owner has ever had (current ones plus those in his owner history).
export const vehiclesOfOwner = (ownerId, vehicles, history = []) =>
  vehicles.filter(v => v.ownerId === ownerId || history.some(h => h.vehicleId === v.id && h.ownerId === ownerId));

// v: form values. ctx: {owners, vehicles, vehicleOwners, payees, companies, payments, today, id}. "" when fine, else the message to show.
export function paymentProblem(v, ctx) {
  if (!PAYMENT_KINDS.includes(v.kind)) return "Choose what was paid.";
  if (!(num(v.amount) > 0)) return "Enter the amount (above zero).";
  if (!isDate(v.date)) return "Choose the date.";
  if (v.date > ctx.today) return "The date is in the future.";
  if (OWNER_KINDS.includes(v.kind)) {
    if (!ctx.owners.some(o => o.id === v.ownerId)) return "Choose the vehicle owner.";
    if (v.vehicleId) {
      const veh = vehiclesOfOwner(v.ownerId, ctx.vehicles, ctx.vehicleOwners).find(x => x.id === v.vehicleId);
      if (!veh) return "That vehicle does not belong to this owner.";
    }
  }
  if (v.kind === "payee_paid") {
    if (!ctx.payees.some(p => p.id === v.payeeId)) return "Choose the payee.";
    if (!HEADS.includes(v.head)) return "Choose whether it is for material, loading or royalty.";
  }
  if (v.kind === "company_received") {
    if (!ctx.companies.some(c => c.id === v.companyId)) return "Choose the company.";
    const d = String(v.deduction ?? "").trim() === "" ? 0 : num(v.deduction);
    if (d < 0) return "A deduction cannot be negative.";
    if (d > 0 && !String(v.deductionReason || "").trim()) return "Enter the reason for the deduction.";
  }
  const ref = normRef(v.reference);
  if (ref) {
    const dup = (ctx.payments || []).find(p => p.id !== ctx.id && normRef(p.reference) === ref);
    if (dup) return `Reference ${String(v.reference).trim()} is already recorded on a payment of ₹${dup.amount} dated ${dup.date}. Each reference can be recorded only once.`;
  }
  return "";
}

// The record to save: only the fields that belong to its kind are kept.
export function buildPayment(v, ctx) {
  const owner = OWNER_KINDS.includes(v.kind), payee = v.kind === "payee_paid", co = v.kind === "company_received";
  return {
    id: ctx.id, kind: v.kind, date: v.date,
    companyId: co ? v.companyId : "", ownerId: owner ? v.ownerId : "", vehicleId: owner ? (v.vehicleId || "") : "", payeeId: payee ? v.payeeId : "", head: payee ? v.head : "",
    amount: r2(num(v.amount)), deduction: co ? r2(num(v.deduction)) : 0, deductionReason: co && num(v.deduction) > 0 ? String(v.deductionReason).trim() : "",
    mode: v.mode || "", reference: String(v.reference || "").trim(), note: String(v.note || "").trim(), imagePath: v.imagePath || "",
    createdBy: ctx.user || "", createdAt: ctx.at || "", ts: ctx.ts || 0,
  };
}

// ── Pinning a payment to trips (display; the vehicle balance does not change) ──
const pinnedOn = (allocs, tripId, exceptPaymentId) => r2((allocs || []).filter(a => a.tripId === tripId && a.paymentId !== exceptPaymentId).reduce((s, a) => s + num(a.amount), 0));
// Fill the chosen trips oldest first, each up to what is still unpaid on it; whatever is left stays on account.
export function suggestAllocs(tripIds, amount, trips, allocs, exceptPaymentId) {
  const chosen = tripIds.map(id => trips.find(t => t.id === id)).filter(Boolean)
    .sort((a, b) => (a.entryDate || "").localeCompare(b.entryDate || "") || String(a.id).localeCompare(String(b.id)));
  let left = r2(num(amount)); const out = [];
  for (const t of chosen) {
    const room = r2(num(t.ownerAmount) - pinnedOn(allocs, t.id, exceptPaymentId));
    const give = r2(Math.min(room, left));
    if (give > 0) { out.push({ tripId: t.id, amount: give }); left = r2(left - give); }
  }
  return out;
}
export function allocProblem(allocs, amount, vehicleId, trips, existing, paymentId) {
  if (!allocs.length) return "";
  if (!vehicleId) return "Choose the vehicle before pinning trips.";
  let sum = 0; const seen = new Set();
  for (const a of allocs) {
    const t = trips.find(x => x.id === a.tripId);
    if (!t || t.vehicleId !== vehicleId) return "Pinned trips must be of the same vehicle as the payment.";
    if (!(num(a.amount) > 0)) return "Enter an amount (above zero) for every pinned trip, or remove the trip.";
    if (seen.has(a.tripId)) return "The same trip is pinned twice.";
    seen.add(a.tripId);
    if (r2(pinnedOn(existing, a.tripId, paymentId) + num(a.amount)) > num(t.ownerAmount)) return `That is more than the trip earned (${t.truckNo || ""} ${t.entryDate}).`;
    sum = r2(sum + num(a.amount));
  }
  if (sum > r2(num(amount))) return "The pinned amounts add up to more than the payment.";
  return "";
}

// ── Company invoices ──
// v: {companyId, invoiceNo, invoiceDate, amount, tripIds}. ctx: {companies?, trips, invoices, id}
export function invoiceProblem(v, ctx) {
  if (!v.companyId) return "Choose the company.";
  if (!String(v.invoiceNo || "").trim()) return "Enter the invoice number.";
  if (!isDate(v.invoiceDate)) return "Choose the invoice date.";
  if (!(num(v.amount) > 0)) return "Enter the invoice amount (above zero).";
  const no = String(v.invoiceNo).trim().toUpperCase();
  if ((ctx.invoices || []).some(i => i.id !== ctx.id && i.companyId === v.companyId && String(i.invoiceNo).trim().toUpperCase() === no)) return `Invoice ${String(v.invoiceNo).trim()} already exists for this company.`;
  for (const id of v.tripIds || []) {
    const t = ctx.trips.find(x => x.id === id);
    if (!t) return "A chosen trip was not found.";
    if (t.companyId !== v.companyId) return `The trip of ${t.truckNo || id} on ${t.entryDate} belongs to another company.`;
    if (t.invoiceId && t.invoiceId !== ctx.id) return `The trip of ${t.truckNo || id} on ${t.entryDate} is already on invoice.`;
  }
  return "";
}
export function invoiceSummary(inv, trips) {
  const tripsAmount = r2(trips.reduce((s, t) => s + num(t.companyAmount), 0));
  return { tripsAmount, difference: r2(num(inv.amount) - tripsAmount), tons: r2(trips.reduce((s, t) => s + num(t.tons), 0)) };
}
export function buildInvoice(v, ctx) {
  const ts = (v.tripIds || []).map(id => ctx.trips.find(t => t.id === id)).filter(Boolean);
  return { id: ctx.id, companyId: v.companyId, contractId: (ts[0] || {}).contractId || v.contractId || "", invoiceNo: String(v.invoiceNo).trim(), invoiceDate: v.invoiceDate,
    amount: r2(num(v.amount)), tons: r2(ts.reduce((s, t) => s + num(t.tons), 0)), imagePath: v.imagePath || "", note: String(v.note || "").trim(),
    ts: ctx.ts || 0, createdBy: ctx.user || "", createdAt: ctx.at || "" };
}
// Which trips get linked to / freed from the invoice (only the trips whose link actually changes).
export function invoiceLinkPlan(invoiceId, tripIds, trips) {
  const want = new Set(tripIds);
  return {
    link: trips.filter(t => want.has(t.id) && t.invoiceId !== invoiceId).map(t => ({ ...t, invoiceId })),
    unlink: trips.filter(t => t.invoiceId === invoiceId && !want.has(t.id)).map(t => ({ ...t, invoiceId: "" })),
  };
}
