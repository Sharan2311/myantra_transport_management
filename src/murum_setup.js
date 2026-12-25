// ─── murum_setup.js — checks and plans for the Murum Setup screens (pure; tested by scripts/murum_setup.test.mjs) ───
import { pickRate, num } from "./husk_logic.js";
import { RATE_KINDS, rateRows } from "./murum_logic.js";

const squash = s => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();
const truckKey = s => String(s || "").replace(/\s+/g, "").toUpperCase();
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const dayBefore = iso => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

export const nameTaken = (list, name, ignoreId) => !!squash(name) && (list || []).some(x => x.id !== ignoreId && squash(x.name) === squash(name));

export const findVehicleByTruck = (vehicles, truckNo, ignoreId) =>
  (vehicles || []).find(v => v.id !== ignoreId && truckKey(v.truckNo) === truckKey(truckNo)) || null;
export function truckProblem(truckNo, vehicles, ignoreId) {
  if (truckKey(truckNo).length < 6) return "Enter the complete truck number (at least 6 characters).";
  if (findVehicleByTruck(vehicles, truckNo, ignoreId)) return "This truck is already added.";
  return "";
}

export function contractProblem({ companyId, name, totalTons }) {
  if (!companyId) return "Choose the company.";
  if (!String(name || "").trim()) return "Enter a contract name.";
  if (!(num(totalTons) > 0)) return "Enter the total quantity in tons (above zero).";
  return "";
}

const NEEDS_CONTRACT = new Set(["company", "owner"]);
const MUST_BE_POSITIVE = new Set(["company", "owner"]);
export function rateProblem({ kind, rate, effectiveFrom, contractId, sourceId }, existing, editId) {
  if (!RATE_KINDS.includes(kind)) return "Unknown rate kind.";
  if (NEEDS_CONTRACT.has(kind) ? !contractId : !sourceId) return NEEDS_CONTRACT.has(kind) ? "Choose the contract." : "Choose the source.";
  const r = String(rate ?? "").trim();
  if (r === "" || !Number.isFinite(+r) || +r < 0) return "Enter the rate per MT (a number, not negative).";
  if (MUST_BE_POSITIVE.has(kind) && !(+r > 0)) return "The rate per MT must be above zero.";
  if (!isDate(effectiveFrom)) return "Choose the date from which this rate applies.";
  const scope = NEEDS_CONTRACT.has(kind) ? contractId : sourceId;
  if (rateRows(existing, kind, scope).some(x => x.id !== editId && x.effectiveFrom === effectiveFrom))
    return "A rate for this already starts on that date. Edit that one, or choose another date.";
  return "";
}

// Newest first. state: "current" (in force on `today`), "upcoming" (starts later), "past".
export function rateHistory(rates, kind, scopeId, today) {
  const rows = rateRows(rates, kind, scopeId);
  const cur = pickRate(rows, today);
  return [...rows].sort((a, b) => (b.effectiveFrom || "").localeCompare(a.effectiveFrom || ""))
    .map(r => ({ ...r, state: cur && cur.id === r.id ? "current" : (r.effectiveFrom || "") > today ? "upcoming" : "past" }));
}

// Changing a vehicle's owner: the old period is closed the day before, a new period starts, the vehicle shows the new owner.
export function ownerChangeProblem(vehicle, history, newOwnerId, fromDate) {
  if (!newOwnerId) return "Choose the new owner.";
  if (!isDate(fromDate)) return "Choose the date from which the new owner applies.";
  if (newOwnerId === vehicle.ownerId) return "This vehicle already belongs to that owner.";
  const latest = (history || []).filter(h => h.vehicleId === vehicle.id).map(h => h.fromDate || "").sort().pop() || "";
  if (latest && fromDate <= latest) return "The date must be after the current owner's start date (" + latest + ").";
  return "";
}
export function ownerChangePlan(vehicle, history, newOwnerId, fromDate, makeId) {
  const mine = (history || []).filter(h => h.vehicleId === vehicle.id);
  const closed = mine.filter(h => !h.toDate).map(h => ({ ...h, toDate: dayBefore(fromDate) }));
  return { vehicle: { ...vehicle, ownerId: newOwnerId }, closed, added: { id: makeId(), vehicleId: vehicle.id, ownerId: newOwnerId, fromDate, toDate: "" } };
}

export function sourceProblem({ name, materialPayeeId, loadingPayeeId, royaltyPayeeId }, payees, sources, editId) {
  if (!String(name || "").trim()) return "Enter the source name.";
  if (nameTaken(sources, name, editId)) return "A source with that name already exists.";
  for (const id of [materialPayeeId, loadingPayeeId, royaltyPayeeId]) if (id && !(payees || []).some(p => p.id === id)) return "Choose a payee from the list.";
  return "";
}
