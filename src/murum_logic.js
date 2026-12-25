// ─── murum_logic.js — pure money rules for the Murum module (no React, no DB) ─
// Plain data in, plain data out, so it is tested with node and reused by the screens and PDFs.
// Reuses the Husk helpers (dated rates, rounding) so both modules price the same way.
//
// Sign convention (same as Husk; confirmed with the owner's worked example):
//   Vehicle ledger : + = M Yantra owes the vehicle owner, − = the vehicle owes M Yantra
//   Payee ledger   : + = M Yantra owes the payee (material / loading / royalty)
//   Company ledger : + = the company owes M Yantra
//
// Rates are PER MT, dated, never overwritten:
//   company   – what the company pays M Yantra            (scope: contractId)
//   owner     – transportation paid to the vehicle owner  (scope: contractId)
//   material  – paid to the material payee of the source  (scope: sourceId)
//   loading   – paid to the loading payee of the source   (scope: sourceId)
//   royalty   – per MT                                    (scope: sourceId)
// Tons are the DESTINATION weighment tons for both the company amount and the owner amount.
import { pickRate, r2, num } from "./husk_logic.js";
import { fullTankPending } from "./diesel_full_tank.js";

export { r2, num };
export const RATE_KINDS = ["company", "owner", "material", "loading", "royalty"];
const CONTRACT_KINDS = new Set(["company", "owner"]);

export const rateRows = (rates, kind, scopeId) =>
  (rates || []).filter(r => r.kind === kind && (CONTRACT_KINDS.has(kind) ? r.contractId === scopeId : r.sourceId === scopeId));
export const murumRateFor = (rates, kind, { contractId, sourceId }, date) =>
  pickRate(rateRows(rates, kind, CONTRACT_KINDS.has(kind) ? contractId : sourceId), date);

// All five rates that apply to a trip on its entry date (null where none is set; a missing royalty counts as 0 and is flagged).
export function ratesForTrip(rates, { contractId, sourceId }, date) {
  const get = k => murumRateFor(rates, k, { contractId, sourceId }, date);
  const rows = Object.fromEntries(RATE_KINDS.map(k => [k, get(k)]));
  const missing = RATE_KINDS.filter(k => !rows[k]);
  return { company: num(rows.company?.rate), owner: num(rows.owner?.rate), material: num(rows.material?.rate), loading: num(rows.loading?.rate), royalty: num(rows.royalty?.rate), missing };
}

// ── Amounts for one trip ─────────────────────────────────────────────────────
export function computeTrip({ tons, company, owner, material = 0, loading = 0, royalty = 0 }) {
  const t = num(tons);
  const companyAmount = r2(t * num(company));
  const ownerAmount = r2(t * num(owner));
  const materialAmount = r2(t * num(material));
  const loadingAmount = r2(t * num(loading));
  const royaltyAmount = r2(t * num(royalty));
  const cost = r2(ownerAmount + materialAmount + loadingAmount + royaltyAmount);
  return { companyAmount, ownerAmount, materialAmount, loadingAmount, royaltyAmount, cost, margin: r2(companyAmount - cost) };
}

// ── Diesel on murum ──────────────────────────────────────────────────────────
const normTruck = s => String(s || "").replace(/\s+/g, "").toUpperCase();
// A murum diesel request that counts against a vehicle: material murum, confirmed, with a real diesel amount.
// A full tank still waiting for its amount is NOT charged yet. The charge is the confirmed diesel PLUS any cash given on the
// request (owner decision, 25 Dec 2026), the same figure the pump balance uses.
export function murumDieselCharge(r) {
  if (!r || String(r.material || "cement").toLowerCase() !== "murum") return null;
  if (r.status !== "confirmed" || fullTankPending(r)) return null;
  const diesel = r.confirmedAmount != null ? num(r.confirmedAmount) : null;
  return diesel != null && diesel > 0 ? r2(diesel + num(r.cashAmount)) : null;
}
// The date a fill is charged: the day it was CONFIRMED (owner decision), from confirmedAt ("9/12/26, 2:00 pm", day first).
// If that text cannot be read, fall back to the request date (ISO).
export function dieselChargeDate(r) {
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(String(r && r.confirmedAt || ""));
  if (m) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    return `${y}-${String(+m[2]).padStart(2, "0")}-${String(+m[1]).padStart(2, "0")}`;
  }
  return String((r && r.date) || "").slice(0, 10);
}

// ── Ledgers ──────────────────────────────────────────────────────────────────
const KIND_ORDER = { Opening: 0, Trip: 1, Diesel: 2, Paid: 3, Returned: 3, Received: 3, Deduction: 4 };
const sortRows = rows => rows.map((r, i) => ({ r, i })).sort((a, b) =>
  (a.r.date || "").localeCompare(b.r.date || "") || (KIND_ORDER[a.r.kind] ?? 9) - (KIND_ORDER[b.r.kind] ?? 9)
  || (a.r.ts || 0) - (b.r.ts || 0) || a.i - b.i).map(x => x.r);
function finish(rows, { from, to } = {}) {
  const sorted = sortRows(rows);
  let run = 0;
  const withBal = sorted.map(r => { run = r2(run + r.amount); return { ...r, balance: run }; });
  let bf = 0, visible = withBal;
  if (from) { const before = withBal.filter(r => (r.date || "") < from); bf = before.length ? before[before.length - 1].balance : 0; visible = withBal.filter(r => (r.date || "") >= from); }
  if (to) visible = visible.filter(r => (r.date || "") <= to);
  const balance = visible.length ? visible[visible.length - 1].balance : (from ? bf : 0);
  const out = from && bf !== 0 ? [{ date: from, kind: "Opening", detail: "Balance brought forward", amount: bf, balance: bf }, ...visible] : visible;
  return { rows: out, balance: r2(balance), total: r2(run) };
}
const sumBy = (rows, kind, key = "amount") => r2(rows.filter(r => r.kind === kind).reduce((s, r) => s + Math.abs(num(r[key])), 0));

// One vehicle. data = {trips, dieselRequests, payments, openings}; vehicle = {id, truckNo}
// payments: kind 'owner_paid' (M Yantra paid the owner) / 'owner_returned' (the vehicle paid M Yantra back)
export function vehicleLedger(data, vehicle, f = {}) {
  const rows = [];
  for (const o of data.openings || []) if (o.partyType === "vehicle" && o.partyId === vehicle.id)
    rows.push({ date: o.asOf, kind: "Opening", detail: "Opening balance", amount: num(o.amount), ts: o.ts });
  for (const t of data.trips || []) if (t.vehicleId === vehicle.id)
    rows.push({ date: t.entryDate, kind: "Trip", tripId: t.id, tons: num(t.tons), rate: num(t.ownerRate), amount: num(t.ownerAmount), ts: t.ts });
  for (const r of data.dieselRequests || []) {
    if (normTruck(r.truckNo) !== normTruck(vehicle.truckNo)) continue;
    const c = murumDieselCharge(r);
    if (c != null) rows.push({ date: dieselChargeDate(r), kind: "Diesel", requestId: r.id, detail: `Diesel indent #${r.indentNo || ""}`, diesel: num(r.confirmedAmount), cash: num(r.cashAmount), amount: -c, ts: r.ts });
  }
  for (const p of data.payments || []) {
    if (p.vehicleId !== vehicle.id) continue;
    if (p.kind === "owner_paid") rows.push({ date: p.date, kind: "Paid", payId: p.id, detail: [p.mode, p.reference, p.note].filter(Boolean).join(" · "), amount: -num(p.amount), ts: p.ts });
    if (p.kind === "owner_returned") rows.push({ date: p.date, kind: "Returned", payId: p.id, detail: [p.mode, p.reference, p.note].filter(Boolean).join(" · "), amount: num(p.amount), ts: p.ts });
  }
  const out = finish(rows, f);
  const v = out.rows;
  return { ...out, tons: r2(v.filter(r => r.kind === "Trip").reduce((s, r) => s + r.tons, 0)), trips: v.filter(r => r.kind === "Trip").length,
    earned: sumBy(v, "Trip"), diesel: sumBy(v, "Diesel"), paid: sumBy(v, "Paid"), returned: sumBy(v, "Returned"),
    pendingFullTank: (data.dieselRequests || []).filter(r => normTruck(r.truckNo) === normTruck(vehicle.truckNo) && String(r.material || "cement").toLowerCase() === "murum" && fullTankPending(r)).length };
}

// An owner = the sum of his vehicles, each counted for HIS OWN PERIOD only. When a vehicle changes owner, the balance of the earlier
// period stays with the earlier owner and the new owner starts from zero on his start date (owner decision, 25 Dec 2026): a trip
// belongs to the owner it was entered with, diesel to the owner on the day it was confirmed, a payment to the owner it was made to.
// Diesel is charged per vehicle and each vehicle keeps its own balance, but when the owner is paid, one vehicle's shortfall is set off
// against another's credit (owner decision). So the owner balance is Σ vehicle balances, adjusted by payments made to / returned by
// the OWNER (ownerId set, no vehicleId). Payments pinned to a vehicle (vehicleId set) are already inside that vehicle's balance.
// data.vehicleOwners = owner history [{vehicleId, ownerId, fromDate, toDate}]. A vehicle with no history is wholly the owner's.
export function ownerSummary(data, owner, vehicles, f = {}) {
  const per = [];
  for (const v of vehicles) {
    const hist = (data.vehicleOwners || []).filter(h => h.vehicleId === v.id);
    if (!hist.length) { per.push({ vehicle: v, ...vehicleLedger(data, v, f) }); continue; }
    const periods = hist.filter(h => h.ownerId === owner.id);
    if (!periods.length) continue;
    const inPeriod = d => periods.some(p => (!p.fromDate || d >= p.fromDate) && (!p.toDate || d <= p.toDate));
    const mine = {
      trips: (data.trips || []).filter(t => t.vehicleId !== v.id || (t.ownerId ? t.ownerId === owner.id : inPeriod(t.entryDate))),
      dieselRequests: (data.dieselRequests || []).filter(r => normTruck(r.truckNo) !== normTruck(v.truckNo) || inPeriod(dieselChargeDate(r))),
      payments: (data.payments || []).filter(p => p.vehicleId !== v.id || !p.ownerId || p.ownerId === owner.id),
      openings: (data.openings || []).filter(o => !(o.partyType === "vehicle" && o.partyId === v.id) || inPeriod(o.asOf)),
    };
    per.push({ vehicle: v, ...vehicleLedger(mine, v, f) });
  }
  const own = (data.payments || []).filter(p => p.ownerId === owner.id && !p.vehicleId && (!f.to || (p.date || "") <= f.to));
  const paid = r2(own.filter(p => p.kind === "owner_paid").reduce((s, p) => s + num(p.amount), 0));
  const returned = r2(own.filter(p => p.kind === "owner_returned").reduce((s, p) => s + num(p.amount), 0));
  const vehiclesBalance = r2(per.reduce((s, x) => s + x.balance, 0));
  return { vehicles: per, vehiclesBalance, ownerPaid: paid, ownerReturned: returned, balance: r2(vehiclesBalance - paid + returned), tons: r2(per.reduce((s, x) => s + x.tons, 0)) };
}

// ── Attaching one diesel fill to several trips (display only) ───────────────────
// A fill can be attached to several trips of the SAME vehicle. The amount is split automatically by the trips' tons, so the shares
// always add up to exactly the fill's charge (confirmed diesel + cash) and can never go above it. Attaching changes no balance:
// the whole fill is already deducted on the vehicle ledger on its confirmation date.
// Why a fill cannot be attached (null = it can). request = diesel request, trip = murum trip, vehicle = the trip's vehicle.
export function attachProblem(request, trip, vehicle, links = []) {
  if (!request || String(request.material || "").toLowerCase() !== "murum") return "Only a murum diesel request can be attached to murum trips.";
  if (murumDieselCharge(request) == null) return "Only a confirmed diesel request with its amount can be attached.";
  if (normTruck(request.truckNo) !== normTruck((vehicle && vehicle.truckNo) || (trip && trip.truckNo))) return "The trip and the diesel request must be for the same vehicle.";
  if (links.some(l => l.requestId === request.id && l.tripId === trip.id)) return "This trip is already attached to this diesel request.";
  return null;
}
// [{requestId, cap, attachedTons, rows:[{tripId, tons, amount}], unattached}] for every eligible fill. links: [{requestId, tripId}]
export function dieselAttachments(requests, trips, links = []) {
  const byTrip = new Map((trips || []).map(t => [t.id, t]));
  const out = [];
  for (const r of requests || []) {
    const cap = murumDieselCharge(r);
    if (cap == null) continue;
    const seen = new Set();
    const mine = [];
    for (const l of links) {
      const t = l.requestId === r.id ? byTrip.get(l.tripId) : null;
      if (t && !seen.has(t.id)) { seen.add(t.id); mine.push(t); }
    }
    const tons = mine.reduce((s, t) => s + num(t.tons), 0);
    let left = cap;
    const rows = mine.map((t, i) => {
      const amount = i === mine.length - 1 ? r2(left) : r2(tons > 0 ? cap * num(t.tons) / tons : 0);
      left = r2(left - amount);
      return { tripId: t.id, tons: num(t.tons), amount };
    });
    const given = tons > 0 ? r2(rows.reduce((s, x) => s + x.amount, 0)) : 0;
    out.push({ requestId: r.id, cap, attachedTons: r2(tons), rows: tons > 0 ? rows : rows.map(x => ({ ...x, amount: 0 })), unattached: r2(cap - given) });
  }
  return out;
}
// {tripId: diesel amount} from dieselAttachments()
export function dieselByTrip(attachments) {
  const m = {};
  for (const a of attachments || []) for (const x of a.rows) m[x.tripId] = r2((m[x.tripId] || 0) + x.amount);
  return m;
}

// Per-trip view (display). dieselByTripMap: from dieselByTrip(). The vehicle ledger stays the truth.
// allocations: [{paymentId, tripId, amount}] — payments pinned to a trip.
export function tripView(trips, dieselByTripMap = {}, allocations = []) {
  const paid = {};
  for (const a of allocations) paid[a.tripId] = r2((paid[a.tripId] || 0) + num(a.amount));
  return trips.map(t => {
    const share = num(dieselByTripMap[t.id]);
    return { tripId: t.id, tons: num(t.tons), earned: num(t.ownerAmount), dieselShare: share, paid: paid[t.id] || 0, balance: r2(num(t.ownerAmount) - share - (paid[t.id] || 0)) };
  });
}

// Material / loading / royalty payee. head = "material" | "loading" | "royalty"; trips carry <head>PayeeId and <head>Amount.
export function payeeLedger(data, head, payeeId, f = {}) {
  const rows = [];
  for (const o of data.openings || []) if (o.partyType === head && o.partyId === payeeId) rows.push({ date: o.asOf, kind: "Opening", detail: "Opening balance", amount: num(o.amount), ts: o.ts });
  for (const t of data.trips || []) if (t[head + "PayeeId"] === payeeId)
    rows.push({ date: t.entryDate, kind: "Trip", tripId: t.id, sourceId: t.sourceId, tons: num(t.tons), rate: num(t[head + "Rate"]), amount: num(t[head + "Amount"]), ts: t.ts });
  for (const p of data.payments || []) if (p.kind === "payee_paid" && p.head === head && p.payeeId === payeeId)
    rows.push({ date: p.date, kind: "Paid", payId: p.id, detail: [p.mode, p.reference, p.note].filter(Boolean).join(" · "), amount: -num(p.amount), ts: p.ts });
  const out = finish(rows, f);
  return { ...out, tons: r2(out.rows.filter(r => r.kind === "Trip").reduce((s, r) => s + r.tons, 0)) };
}

// Company receivable: billed (destination tons × company rate) less receipts and the company's deductions.
export function companyLedger(data, companyId, f = {}) {
  const rows = [];
  for (const o of data.openings || []) if (o.partyType === "company" && o.partyId === companyId) rows.push({ date: o.asOf, kind: "Opening", detail: "Opening balance", amount: num(o.amount), ts: o.ts });
  for (const t of data.trips || []) if (t.companyId === companyId)
    rows.push({ date: t.entryDate, kind: "Trip", tripId: t.id, truckNo: t.truckNo, tons: num(t.tons), rate: num(t.companyRate), amount: num(t.companyAmount), ts: t.ts });
  for (const p of data.payments || []) if (p.kind === "company_received" && p.companyId === companyId) {
    rows.push({ date: p.date, kind: "Received", payId: p.id, detail: [p.mode, p.reference, p.note].filter(Boolean).join(" · "), amount: -num(p.amount), ts: p.ts });
    if (num(p.deduction) > 0) rows.push({ date: p.date, kind: "Deduction", payId: p.id, detail: p.deductionReason || "Deduction", amount: -num(p.deduction), ts: p.ts });
  }
  const out = finish(rows, f);
  return { ...out, tons: r2(out.rows.filter(r => r.kind === "Trip").reduce((s, r) => s + r.tons, 0)), billed: sumBy(out.rows, "Trip"), received: sumBy(out.rows, "Received"), deducted: sumBy(out.rows, "Deduction") };
}

// Progress against the contract quantity (e.g. 25,000 MT).
export function progress(trips, contractTons) {
  const done = r2((trips || []).reduce((s, t) => s + num(t.tons), 0));
  return { done, remaining: r2(Math.max(0, num(contractTons) - done)), percent: num(contractTons) > 0 ? r2(done * 100 / num(contractTons)) : 0 };
}
