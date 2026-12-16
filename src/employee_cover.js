// Covering a still-negative trip from the assigned employee's OTHER trips (By Employee balances).
// The owner picks trips; amounts are taken oldest first, the last trip may be used in part; each used trip gets a
// payment row (no UTR) with a note. Pure: the screen does the saving.
import { tripBalancePlain } from "./trip_balance.js";
const r2 = (x) => Math.round((+x || 0) * 100) / 100;

// Other trips of this employee that still have a balance, oldest first.
export const coverCandidates = (trips, driverPays, empId, excludeTripId) => {
  if (!empId) return [];
  const paid = {};
  for (const p of driverPays || []) paid[p.tripId] = (paid[p.tripId] || 0) + (+p.amount || 0);
  return (trips || [])
    .filter((t) => t.id !== excludeTripId && (t.assignedEmpId || "") === empId)
    .map((t) => ({ id: t.id, lrNo: t.lrNo || "", truckNo: t.truckNo || "", date: t.date || "", balance: r2(tripBalancePlain(t, paid[t.id] || 0)) }))
    .filter((c) => c.balance > 0.004)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.lrNo).localeCompare(String(b.lrNo)));
};

// Take `need` from the selected trips in the order given (candidates are already oldest first).
export const allocateCover = (candidates, selectedIds, need) => {
  const sel = new Set(selectedIds || []);
  let left = r2(need); const allocs = [];
  for (const c of candidates || []) {
    if (left <= 0) break;
    if (!sel.has(c.id)) continue;
    const amount = r2(Math.min(c.balance, left));
    if (amount > 0) { allocs.push({ id: c.id, lrNo: c.lrNo, truckNo: c.truckNo, amount, part: amount < c.balance }); left = r2(left - amount); }
  }
  return { allocs, total: r2(allocs.reduce((s, a) => s + a.amount, 0)), left };
};

// Suggest trips, oldest first, until the need is covered.
export const suggestSelection = (candidates, need) => {
  const ids = []; let sum = 0;
  for (const c of candidates || []) { if (sum >= need) break; ids.push(c.id); sum = r2(sum + c.balance); }
  return ids;
};

export const coverNote = (negLrNo) => `Used to cover excess diesel of LR ${negLrNo || "—"}`;

export const coverPayRows = (allocs, { negLrNo, empName = "", by = "", today = "", now = "", newId }) =>
  allocs.map((a) => ({ id: newId(), tripId: a.id, truckNo: a.truckNo, lrNo: a.lrNo, amount: a.amount, utr: "", date: today,
    paidTo: empName, notes: coverNote(negLrNo), createdBy: by, createdAt: now }));

// How much of a still-negative trip is NOT yet covered from employee trips (edits must not ask twice).
export const needAfterEmployee = (short, negCover) => Math.max(0, r2((+short || 0) - (+negCover?.employeeCovered || 0)));

// Excess-diesel wallet debit for a trip: what is negative, less what other trips already covered.
export const xdExcess = (net, negCover) => (net < 0 ? Math.max(0, r2(-net - (+negCover?.employeeCovered || 0))) : 0);

// Record on the trip (negCover) what was taken from which trip.
export const addEmployeeCover = (prev, from, { by = "", at = "", short } = {}) => {
  const p = { tafalCut: 0, pouchCut: 0, short: 0, ...(prev || {}) };
  if (short !== undefined) p.short = short;
  const total = r2((p.employeeCovered || 0) + from.reduce((s, f) => s + f.amount, 0));
  return { ...p, employeeCovered: total, employeeFrom: [...(p.employeeFrom || []), ...from.map((f) => ({ lrNo: f.lrNo, amount: f.amount }))], by, at };
};
