// ─── murum_trips.js — building, correcting and re-pricing murum trips (pure; tested by scripts/murum_trips.test.mjs) ───
// A trip freezes its rates, amounts and payees when it is saved, so later rate or payee changes never move a saved trip.
// A rate that is not decided yet (royalty "tbd") does not block the trip: it saves as 0, is listed in ratesMissing, and
// repriceTrips() fills it in later, for flagged trips only, with the rate in force on each trip's own date.
import { num, r2, ratesForTrip, murumRateFor, computeTrip, RATE_KINDS } from "./murum_logic.js";

const HEADS = ["material", "loading", "royalty"];
const cap = s => s[0].toUpperCase() + s.slice(1);
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const slipKey = s => String(s || "").trim().toUpperCase();

// The owner of a vehicle on a given day, from its owner history; the current owner when there is no history for that day.
export function ownerAt(vehicle, history, date) {
  const mine = (history || []).filter(h => h.vehicleId === vehicle.id && (!h.fromDate || h.fromDate <= date) && (!h.toDate || h.toDate >= date));
  mine.sort((a, b) => (b.fromDate || "").localeCompare(a.fromDate || ""));
  return mine.length ? mine[0].ownerId : vehicle.ownerId;
}

// "" or the message when this weighbridge slip number was already entered on the contract (blank slip numbers are never compared).
export function slipProblem(trips, contractId, slipNo, ignoreId) {
  const k = slipKey(slipNo);
  if (!k) return "";
  const dup = (trips || []).find(x => x.id !== ignoreId && x.contractId === contractId && slipKey(x.slipNo) === k);
  return dup ? `Slip ${String(slipNo).trim()} is already entered (${dup.truckNo}, ${dup.entryDate}).` : "";
}

const amountsOf = x => computeTrip({ tons: x.tons, company: x.companyRate, owner: x.ownerRate, material: x.materialRate, loading: x.loadingRate, royalty: x.royaltyRate });
const withAmounts = x => { const a = amountsOf(x); return { ...x, companyAmount: a.companyAmount, ownerAmount: a.ownerAmount, materialAmount: a.materialAmount, loadingAmount: a.loadingAmount, royaltyAmount: a.royaltyAmount }; };

// input: {entryDate, contractId, sourceId, vehicleId, tons, slipNo, note}
// ctx: {contracts, sources, vehicles, vehicleOwners, rates, trips, today, id, meta:{enteredBy, enteredAt, ts}}
// → {error} or {trip, warnings}
export function buildTrip(input, ctx) {
  const tons = num(input.tons);
  if (!(tons > 0)) return { error: "Enter the tons delivered (above zero)." };
  if (!isDate(input.entryDate)) return { error: "Choose the trip date." };
  if (input.entryDate > ctx.today) return { error: "The trip date is in the future." };
  const contract = ctx.contracts.find(c => c.id === input.contractId);
  if (!contract) return { error: "Choose the contract." };
  if (!contract.active) return { error: "This contract is inactive." };
  const source = ctx.sources.find(s => s.id === input.sourceId);
  if (!source) return { error: "Choose the source (loading point)." };
  const vehicle = ctx.vehicles.find(v => v.id === input.vehicleId);
  if (!vehicle) return { error: "Choose the vehicle." };
  const slipErr = slipProblem(ctx.trips, contract.id, input.slipNo, ctx.id);
  if (slipErr) return { error: slipErr };
  const r = ratesForTrip(ctx.rates, { contractId: contract.id, sourceId: source.id }, input.entryDate);
  const payee = { material: source.materialPayeeId || "", loading: source.loadingPayeeId || "", royalty: source.royaltyPayeeId || "" };
  for (const h of HEADS) if (r[h] > 0 && !payee[h]) return { error: `Set the ${h} payee for source ${source.name} first (Setup → Sources).` };
  const m = ctx.meta || {};
  const trip = withAmounts({
    id: ctx.id, entryDate: input.entryDate, contractId: contract.id, companyId: contract.companyId, sourceId: source.id,
    vehicleId: vehicle.id, truckNo: vehicle.truckNo, ownerId: ownerAt(vehicle, ctx.vehicleOwners, input.entryDate),
    tons, slipNo: String(input.slipNo || "").trim(), slipImagePath: input.slipImagePath || "",
    companyRate: r.company, ownerRate: r.owner, materialRate: r.material, loadingRate: r.loading, royaltyRate: r.royalty,
    materialPayeeId: payee.material, loadingPayeeId: payee.loading, royaltyPayeeId: payee.royalty,
    invoiceId: "", note: String(input.note || "").trim(), ratesMissing: r.missing.join(","),
    enteredBy: m.enteredBy || "", enteredAt: m.enteredAt || "", editedBy: "", editedAt: "", ts: m.ts || 0,
  });
  const warnings = [];
  if (tons > 60) warnings.push(`${tons} tons is very heavy for one trip. Check the weighbridge slip.`);
  return { trip, warnings };
}

// Weighbridge correction: new tons, recalculated with the trip's OWN saved rates. null when the tons are not valid.
export function retons(trip, tons) {
  const t = num(tons);
  if (!(t > 0)) return null;
  return withAmounts({ ...trip, tons: t });
}

// Fill in rates that were missing at entry. Only flagged trips are touched. A head is applied only when its rate now exists for the
// trip's date AND a payee is known (the trip's own, else the source's current one); otherwise it stays flagged.
export function repriceTrips(trips, rates, sources) {
  const updated = []; const stillMissing = [];
  for (const trip of trips) {
    const flagged = String(trip.ratesMissing || "").split(",").filter(Boolean);
    if (!flagged.length) continue;
    const src = (sources || []).find(s => s.id === trip.sourceId) || {};
    const next = { ...trip }; const left = [];
    for (const kind of flagged) {
      const row = murumRateFor(rates, kind, { contractId: trip.contractId, sourceId: trip.sourceId }, trip.entryDate);
      if (!row) { left.push(kind); continue; }
      if (HEADS.includes(kind) && num(row.rate) > 0) {
        const pk = kind + "PayeeId";
        const p = trip[pk] || src[pk] || "";
        if (!p) { left.push(kind); continue; }
        next[pk] = p;
      }
      next[kind + "Rate"] = num(row.rate);
    }
    if (left.length === flagged.length) { stillMissing.push(trip); continue; }
    updated.push({ ...withAmounts(next), ratesMissing: left.join(",") });
  }
  return { updated, stillMissing };
}

// A trip with anything attached cannot be deleted. context: {allocs, links} each with tripId.
export function deleteProblem(trip, { allocs = [], links = [] } = {}) {
  if (allocs.some(a => a.tripId === trip.id)) return "A payment is pinned to this trip. Remove that first.";
  if (links.some(l => l.tripId === trip.id)) return "A diesel fill is attached to this trip. Detach it first.";
  if (trip.invoiceId) return "This trip is on a company invoice. Remove it from the invoice first.";
  return "";
}
