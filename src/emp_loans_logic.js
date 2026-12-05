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

// Employee a vehicle's trips are attached to: the one on its most recent trip, else the one with most trips.
export const tripEmployeeFor = (trips, employees, truckNo) => {
  const ok = new Set((employees || []).map((e) => e.id));
  const mine = (trips || []).filter((t) => up(t.truckNo) === up(truckNo) && t.assignedEmpId && ok.has(t.assignedEmpId));
  if (!mine.length) return null;
  const latest = [...mine].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")))[0];
  if (latest?.assignedEmpId) return latest.assignedEmpId;
  const cnt = {};
  mine.forEach((t) => (cnt[t.assignedEmpId] = (cnt[t.assignedEmpId] || 0) + 1));
  return Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
};

// Order: the entry's own link, then the single employee with this truck in Linked Trucks, then the trips rule.
export const resolveEmpId = (txn, veh, employees, tripEmp = null) => {
  if (txn?.empId && (employees || []).some((e) => e.id === txn.empId)) return txn.empId;
  const c = employeesForTruck(employees, veh?.truckNo);
  if (c.length === 1) return c[0].id;
  return tripEmp || null;
};

// One ledger (loans or shortages) of one vehicle -> chunks with how much of each is repaid.
const ledgerOf = (veh, employees, tripEmp, { stored, txns, giveTypes, recType }) => {
  const list = txns || [];
  const gives = list
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => giveTypes.includes(t.type))
    .sort((a, b) => (b.t.opening ? 1 : 0) - (a.t.opening ? 1 : 0) || String(a.t.date || "").localeCompare(String(b.t.date || "")) || a.i - b.i)
    .map(({ t }) => ({
      kind: t.type, txnId: t.id, date: t.date || "", lrNo: t.lrNo || "", note: t.note || "",
      amount: num(t.amount), empId: resolveEmpId(t, veh, employees, tripEmp), explicitEmp: !!t.empId, viaTrips: !t.empId && employeesForTruck(employees, veh?.truckNo).length !== 1 && !!tripEmp,
    }));
  const entrySum = gives.reduce((s, c) => s + c.amount, 0);
  const opening = r2(Math.max(0, num(stored) - entrySum));
  const chunks = [];
  if (opening > 0) {
    chunks.push({ kind: "opening", txnId: null, date: "", lrNo: "", note: "Opening balance (no entry)",
      amount: opening, empId: resolveEmpId(null, veh, employees, tripEmp), explicitEmp: false, viaTrips: employeesForTruck(employees, veh?.truckNo).length !== 1 && !!tripEmp });
  }
  chunks.push(...gives);
  const recs = list
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => t.type === recType)
    .sort((a, b) => String(a.t.date || "").localeCompare(String(b.t.date || "")) || a.i - b.i)
    .map(({ t }) => ({ date: t.date || "", lrNo: t.lrNo || "", left: num(t.amount) }));
  let ri = 0;
  const out = chunks.map((c) => {
    let need = c.amount;
    const got = [];
    while (need > 0.004 && ri < recs.length) {
      const r = recs[ri];
      if (r.left <= 0.004) { ri++; continue; }
      const use = Math.min(r.left, need);
      got.push({ date: r.date, lrNo: r.lrNo, amount: r2(use) });
      r.left = r2(r.left - use); need = r2(need - use);
    }
    const rec = r2(got.reduce((a, g) => a + g.amount, 0));
    return { ...c, vehicleId: veh.id, truckNo: veh.truckNo, ownerName: String(veh.ownerName || "").trim(), recs: got, recovered: rec, balance: r2(c.amount - rec) };
  });
  const pool = r2(recs.reduce((a, r) => a + Math.max(0, r.left), 0));
  return { chunks: out, overRecovered: r2(pool), mismatch: entrySum > num(stored) + 0.5 ? r2(entrySum - num(stored)) : 0 };
};

const blank = () => ({ given: 0, recovered: 0, balance: 0, items: [] });

export const employeeLoanBook = (vehicles, employees, trips = []) => {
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
    const tripEmp = tripEmployeeFor(trips, employees, v.truckNo);
    const L = ledgerOf(v, employees, tripEmp, { stored: v.loan, txns: v.loanTxns, giveTypes: ["given", "loan"], recType: "recovery" });
    const S = ledgerOf(v, employees, tripEmp, { stored: v.shortageOwed, txns: v.shortageTxns, giveTypes: ["shortage"], recType: "recovery" });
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

// ── Grouping and report ─────────────────────────────────────────────────────
// items: chunks (loans or shortages). -> owners (most due first) -> vehicles (most due first).
export const groupByOwner = (items) => {
  const owners = new Map();
  for (const c of items || []) {
    const key = c.ownerName || "";
    const o = owners.get(key) || { owner: key, given: 0, recovered: 0, balance: 0, vmap: new Map() };
    const v = o.vmap.get(c.vehicleId) || { vehicleId: c.vehicleId, truckNo: c.truckNo, ownerName: key, given: 0, recovered: 0, balance: 0, items: [] };
    v.given = r2(v.given + c.amount); v.recovered = r2(v.recovered + c.recovered); v.balance = r2(v.balance + c.balance); v.items.push(c);
    o.given = r2(o.given + c.amount); o.recovered = r2(o.recovered + c.recovered); o.balance = r2(o.balance + c.balance);
    o.vmap.set(c.vehicleId, v); owners.set(key, o);
  }
  return [...owners.values()]
    .map(({ vmap, ...o }) => ({ ...o, vehicles: [...vmap.values()].sort((a, b) => b.balance - a.balance || a.truckNo.localeCompare(b.truckNo)) }))
    .sort((a, b) => b.balance - a.balance || a.owner.localeCompare(b.owner));
};

const esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const inr = (n) => "₹" + Math.round(num(n)).toLocaleString("en-IN");
const dmy = (d) => { if (!d) return "—"; const [y, m, dy] = String(d).split("-"); return dy ? `${dy}-${m}-${y}` : d; };

// loans / shortages: arrays of vehicle groups (from groupByOwner(...).vehicles) for ONE owner or ONE vehicle.
export const loanReportHtml = ({ company = "", empName = "", date = "", title = "", loans = [], shortages = [] } = {}) => {
  const tot = (a) => a.reduce((s, v) => ({ given: s.given + v.given, recovered: s.recovered + v.recovered, balance: s.balance + v.balance }), { given: 0, recovered: 0, balance: 0 });
  const sect = (label, groups) => {
    if (!groups.length) return "";
    const t = tot(groups);
    const per = groups.map((v) => {
      const gives = [...v.items].sort((a, b) => String(b.date).localeCompare(String(a.date)));
      const recs = v.items.flatMap((c) => c.recs).sort((a, b) => String(b.date).localeCompare(String(a.date)));
      return `<h3>${esc(v.truckNo)} — ${v.balance > 0.5 ? "due " + inr(v.balance) : "cleared"}</h3>
<table><tr><th>${label} given</th><th>LR</th><th class="n">Amount</th><th class="n">Recovered</th><th class="n">Balance</th></tr>
${gives.map((c) => `<tr><td>${c.kind === "opening" ? "Opening balance" : esc(dmy(c.date))}</td><td>${esc(c.lrNo || "—")}</td><td class="n">${inr(c.amount)}</td><td class="n">${inr(c.recovered)}</td><td class="n">${inr(c.balance)}</td></tr>`).join("")}
<tr><th colspan="2">Total</th><th class="n">${inr(v.given)}</th><th class="n">${inr(v.recovered)}</th><th class="n">${inr(v.balance)}</th></tr></table>
${recs.length ? `<table><tr><th>Recovered on</th><th>LR</th><th class="n">Amount</th></tr>${recs.map((r) => `<tr><td>${esc(dmy(r.date))}</td><td>${esc(r.lrNo || "—")}</td><td class="n">${inr(r.amount)}</td></tr>`).join("")}</table>` : ""}`;
    }).join("");
    return `<h2>${label}s</h2><div class="box">Given <b>${inr(t.given)}</b> · Recovered <b>${inr(t.recovered)}</b> · Balance to recover <b>${inr(t.balance)}</b></div>${per}`;
  };
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)} — Loan report</title>
<style>body{font-family:Arial,sans-serif;font-size:12px;color:#111;padding:20px}h1{font-size:18px;margin:0}h2{font-size:15px;margin:18px 0 4px}h3{font-size:13px;margin:14px 0 4px}table{border-collapse:collapse;width:100%;margin-top:6px}th,td{border:1px solid #ccc;padding:5px 7px;text-align:left}th{background:#f3f3f3}.n{text-align:right}.box{background:#f6f6f6;border:1px solid #ddd;padding:8px;margin-top:6px}</style></head><body>
<h1>${esc(company)} — Loan &amp; shortage report</h1>
<div>${esc(title)} · through ${esc(empName)} · as on ${esc(date)}</div>
${sect("Loan", loans)}${sect("Shortage", shortages)}
${!loans.length && !shortages.length ? "<p>Nothing recorded.</p>" : ""}
</body></html>`;
};
