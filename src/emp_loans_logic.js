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
      kind: t.type, txnId: t.id, date: t.date || "", lrNo: t.lrNo || "", note: t.note || "", ref: t.ref || "", accountName: t.accountName || "",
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
    .map(({ t }) => ({ date: t.date || "", lrNo: t.lrNo || "", ref: t.ref || "", note: t.note || "", left: num(t.amount) }));
  let ri = 0;
  const out = chunks.map((c) => {
    let need = c.amount;
    const got = [];
    while (need > 0.004 && ri < recs.length) {
      const r = recs[ri];
      if (r.left <= 0.004) { ri++; continue; }
      const use = Math.min(r.left, need);
      got.push({ date: r.date, lrNo: r.lrNo, ref: r.ref, note: r.note, amount: r2(use) });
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
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dmy = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || "")); return m ? `${m[3]} ${MON[+m[2] - 1]} ${m[1]}` : (d || "—"); };

// Same look as the vehicle-card "Loan Report": logo header, three KPI boxes, blue-headed tables.
// loans / shortages: vehicle groups (from groupByOwner(...).vehicles) for ONE owner or ONE vehicle.
export const loanReportHtml = ({ company = "", logo = "", empName = "", date = "", title = "", loans = [], shortages = [] } = {}) => {
  const tot = (a) => a.reduce((s, v) => ({ given: s.given + v.given, recovered: s.recovered + v.recovered, balance: s.balance + v.balance }), { given: 0, recovered: 0, balance: 0 });
  const kpi = (t) => `<div style="margin-bottom:14px"><div class="kpi"><div class="kv" style="color:#dc2626">${inr(t.given)}</div><div class="kl">TOTAL GIVEN</div></div><div class="kpi"><div class="kv" style="color:#15803d">${inr(t.recovered)}</div><div class="kl">RECOVERED</div></div><div class="kpi"><div class="kv" style="color:${t.balance > 0.5 ? "#dc2626" : "#15803d"}">${inr(t.balance)}</div><div class="kl">BALANCE</div></div></div>`;
  const table = (head, rows) => `<div class="wrap"><table><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr>${rows.join("")}</table></div>`;
  const sect = (word, groups) => {
    if (!groups.length) return "";
    const items = groups.flatMap((v) => v.items).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    // one row per recovery: a recovery that repaid two loans is shown once, summed
    const merged = new Map();
    for (const c of items) for (const r of c.recs) {
      const k = [c.vehicleId, r.date, r.lrNo, r.ref].join("|");
      const m = merged.get(k) || { ...r, amount: 0, truckNo: c.truckNo };
      m.amount += r.amount; merged.set(k, m);
    }
    const recs = [...merged.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const givenRows = items.map((c) => `<tr><td>${c.kind === "opening" ? "Opening balance" : esc(dmy(c.date))}</td><td style="font-weight:700;color:#dc2626">${inr(c.amount)}</td>${word === "Loan" ? `<td>${esc(c.ref || "—")}</td><td>${esc(c.accountName || "—")}</td>` : `<td>${esc(c.lrNo || "—")}</td>`}<td>${esc(c.truckNo)}</td><td>${esc(c.note || "—")}</td></tr>`);
    const recRows = recs.map((r) => `<tr><td>${esc(dmy(r.date))}</td><td style="font-weight:700;color:#15803d">${inr(r.amount)}</td><td>${esc(r.lrNo || "—")}</td><td>${esc(r.ref || "—")}</td><td>${esc(r.truckNo)}</td><td>${esc(r.note || "—")}</td></tr>`);
    const byVeh = groups.map((v) => `<tr><td>${esc(v.truckNo)}</td><td>${inr(v.given)}</td><td>${inr(v.recovered)}</td><td style="font-weight:700;color:${v.balance > 0.5 ? "#dc2626" : "#15803d"}">${inr(v.balance)}</td></tr>`);
    return `<h2>${word === "Loan" ? "Vehicle Loans" : "Shortages"} — summary</h2>${kpi(tot(groups))}
${groups.length > 1 ? table(["Vehicle", "Given", "Recovered", "Balance"], byVeh) : ""}
<h2>${word} ${word === "Loan" ? "Disbursements" : "Entries"} (${items.length})</h2>
${table(word === "Loan" ? ["Date", "Amount", "Reference", "Account Credited", "Vehicle", "Note"] : ["Date", "Amount", "LR No", "Vehicle", "Note"], givenRows)}
<h2>${word} Recoveries (${recs.length})</h2>
${recs.length ? table(["Date", "Amount", "LR No", "Reference", "Vehicle", "Note"], recRows) : "<p style='color:#999;font-style:italic'>No recoveries recorded.</p>"}`;
  };
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Loan Report — ${esc(title)}</title><style>
body{font-family:Arial,sans-serif;font-size:11px;margin:20px}
h2{font-size:14px;margin:16px 0 6px;border-bottom:2px solid #eee;padding-bottom:4px}
.wrap{overflow-x:auto}table{width:100%;border-collapse:collapse;margin-bottom:10px}
th{background:#1565c0;color:#fff;padding:5px 8px;font-size:10px;text-align:left}
td{padding:5px 8px;border-bottom:1px solid #eee;font-size:11px}td:first-child{white-space:nowrap}
.header{display:flex;align-items:center;gap:12px;margin-bottom:10px;padding-bottom:8px;border-bottom:2px solid #1565c0}
img.logo{width:48px;height:48px;border-radius:8px;object-fit:cover}
.kpi{display:inline-block;border:1px solid #ddd;border-radius:6px;padding:8px 10px;margin:3px;text-align:center;min-width:96px}
.kv{font-size:15px;font-weight:800}.kl{font-size:9px;color:#888;margin-top:2px}
@media print{*{-webkit-print-color-adjust:exact!important}}
</style></head><body>
<div class="header">${logo ? `<img src="${esc(logo)}" class="logo" alt=""/>` : ""}<div>
<div style="font-size:7px;text-transform:uppercase;letter-spacing:2px;color:#1565c0;font-weight:700">${esc(company)}</div>
<div style="font-size:18px;font-weight:800">Loan Report — ${esc(title)}</div>
<div style="font-size:10px;color:#888">Through ${esc(empName)} · Generated ${esc(dmy(date))}</div></div></div>
${sect("Loan", loans)}${sect("Shortage", shortages)}
${!loans.length && !shortages.length ? "<p style='color:#999;font-style:italic'>Nothing recorded.</p>" : ""}
</body></html>`;
};
