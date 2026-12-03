// Per-employee view of vehicle loans and shortages.
// A loan/shortage belongs to the employee linked on its entry (txn.empId); if the entry has none,
// to the single employee whose Linked Trucks contain that vehicle; otherwise it is "not linked".
// Recoveries carry no employee, so on each vehicle they repay the OLDEST loan first.
// The "opening balance" (stored vehicle total minus the entries that explain it) is the oldest loan.
// This module only reads; nothing here changes stored totals.
const up = (s) => String(s || "").toUpperCase().trim();
const num = (x) => +x || 0;
const r2 = (x) => Math.round(x * 100) / 100;

export const employeesForTruck = (employees, truckNo) =>
  (employees || []).filter((e) => (e.linkedTrucks || []).some((t) => up(t) === up(truckNo)));

export const resolveEmpId = (txn, veh, employees) => {
  if (txn?.empId && (employees || []).some((e) => e.id === txn.empId)) return txn.empId;
  const c = employeesForTruck(employees, veh?.truckNo);
  return c.length === 1 ? c[0].id : null;
};

// One ledger (loans or shortages) of one vehicle -> chunks with how much of each is repaid.
const ledgerOf = (veh, employees, { stored, txns, giveTypes, recType }) => {
  const list = txns || [];
  const gives = list
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => giveTypes.includes(t.type))
    .sort((a, b) => (b.t.opening ? 1 : 0) - (a.t.opening ? 1 : 0) || String(a.t.date || "").localeCompare(String(b.t.date || "")) || a.i - b.i)
    .map(({ t }) => ({
      kind: t.type, txnId: t.id, date: t.date || "", lrNo: t.lrNo || "", note: t.note || "",
      amount: num(t.amount), empId: resolveEmpId(t, veh, employees), explicitEmp: !!t.empId,
    }));
  const entrySum = gives.reduce((s, c) => s + c.amount, 0);
  const opening = r2(Math.max(0, num(stored) - entrySum));
  const chunks = [];
  if (opening > 0) {
    chunks.push({ kind: "opening", txnId: null, date: "", lrNo: "", note: "Opening balance (no entry)",
      amount: opening, empId: resolveEmpId(null, veh, employees), explicitEmp: false });
  }
  chunks.push(...gives);
  let pool = list.filter((t) => t.type === recType).reduce((s, t) => s + num(t.amount), 0);
  const out = chunks.map((c) => {
    const use = Math.min(pool, c.amount);
    pool = r2(pool - use);
    return { ...c, vehicleId: veh.id, truckNo: veh.truckNo, recovered: r2(use), balance: r2(c.amount - use) };
  });
  return { chunks: out, overRecovered: r2(pool), mismatch: entrySum > num(stored) + 0.5 ? r2(entrySum - num(stored)) : 0 };
};

const blank = () => ({ given: 0, recovered: 0, balance: 0, items: [] });

export const employeeLoanBook = (vehicles, employees) => {
  const by = {};
  const unlinked = { loans: [], shortages: [] };
  const overRecovered = [];
  const mismatches = [];
  const put = (field, c) => {
    if (!c.empId) { unlinked[field].push(c); return; }
    const e = (by[c.empId] ||= { loans: blank(), shortages: blank() });
    const b = e[field];
    b.given = r2(b.given + c.amount); b.recovered = r2(b.recovered + c.recovered); b.balance = r2(b.balance + c.balance);
    b.items.push(c);
  };
  for (const v of vehicles || []) {
    const L = ledgerOf(v, employees, { stored: v.loan, txns: v.loanTxns, giveTypes: ["given", "loan"], recType: "recovery" });
    const S = ledgerOf(v, employees, { stored: v.shortageOwed, txns: v.shortageTxns, giveTypes: ["shortage"], recType: "recovery" });
    L.chunks.forEach((c) => put("loans", c));
    S.chunks.forEach((c) => put("shortages", c));
    if (L.overRecovered > 0) overRecovered.push({ vehicleId: v.id, truckNo: v.truckNo, kind: "loan", amount: L.overRecovered });
    if (S.overRecovered > 0) overRecovered.push({ vehicleId: v.id, truckNo: v.truckNo, kind: "shortage", amount: S.overRecovered });
    if (L.mismatch) mismatches.push({ vehicleId: v.id, truckNo: v.truckNo, kind: "loan", amount: L.mismatch });
    if (S.mismatch) mismatches.push({ vehicleId: v.id, truckNo: v.truckNo, kind: "shortage", amount: S.mismatch });
  }
  const sum = (a) => a.reduce((s, c) => s + c.balance, 0);
  unlinked.loanBalance = r2(sum(unlinked.loans));
  unlinked.shortageBalance = r2(sum(unlinked.shortages));
  return { byEmp: by, unlinked, overRecovered, mismatches };
};

export const emptyBook = () => ({ loans: blank(), shortages: blank() });
