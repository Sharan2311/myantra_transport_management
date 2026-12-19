// Party Portal: filter by party name, and a statement PDF of that party (invoice by invoice).
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Same party typed with different case / spacing is one party.
export const normParty = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();

// Distinct party names of the given trips (display = most frequent spelling), most trips first. Trips without a name are counted apart.
export function partyOptions(trips) {
  const by = new Map(); let noName = 0;
  for (const t of trips || []) {
    const raw = String(t.partyName || "").replace(/\s+/g, " ").trim();
    if (!raw) { noName++; continue; }
    const k = normParty(raw);
    const e = by.get(k) || { key: k, count: 0, spellings: new Map() };
    e.count++; e.spellings.set(raw, (e.spellings.get(raw) || 0) + 1);
    by.set(k, e);
  }
  const list = [...by.values()].map((e) => ({ key: e.key, count: e.count, name: [...e.spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0] }));
  list.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return { list, noName };
}

// "" = no party filter. Otherwise the trip's party must be the same party (case / spacing ignored).
export const matchesParty = (trip, partyKey) => !partyKey || normParty(trip.partyName) === partyKey;

// groups = [{ trip, rows }] exactly as shown in the portal table; rowAmt(trip,row) = the amount the table shows for that row.
// Result: invoice by invoice (invoice no. + date), each with its DIs and a subtotal; DIs without an invoice yet come last.
export function buildPartyStatement(groups, rowAmt) {
  const inv = new Map(); const unbilled = [];
  let total = 0, dis = 0;
  for (const { trip: t, rows } of groups || []) for (const d of rows || []) {
    const line = { date: t.date || "", lrNo: t.lrNo || "", truckNo: t.truckNo || "", diNo: d.diNo || "", grNo: d.grNo || "", qty: +d.qty || 0,
      amount: +rowAmt(t, d) || 0, status: d.paid ? "Paid" : d.billed ? "Billed" : d.sentForBilling ? "Sent for Billing" : "Not Billed" };
    total += line.amount; dis++;
    const no = String(d.invoiceNo || "").trim();
    if (!no) { unbilled.push(line); continue; }
    const g = inv.get(no) || { invoiceNo: no, invoiceDate: d.invoiceDate || "", lines: [], subtotal: 0 };
    g.lines.push(line); g.subtotal += line.amount; if (!g.invoiceDate && d.invoiceDate) g.invoiceDate = d.invoiceDate;
    inv.set(no, g);
  }
  const invoices = [...inv.values()].sort((a, b) => String(a.invoiceDate).localeCompare(String(b.invoiceDate)) || a.invoiceNo.localeCompare(b.invoiceNo));
  for (const g of invoices) g.lines.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.diNo.localeCompare(b.diNo));
  unbilled.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.diNo.localeCompare(b.diNo));
  return { invoices, unbilled, totals: { invoices: invoices.length, dis, amount: total, unbilledAmount: unbilled.reduce((s, l) => s + l.amount, 0) } };
}

export function partyStatementHtml(st, { partyName = "", company = "", generated = "", fmt = (x) => x, logo = "", filterSummary = "" } = {}) {
  const head = "<tr><th>Date</th><th>LR</th><th>Vehicle</th><th>DI</th><th>GR</th><th style=\"text-align:right\">Qty</th><th>Status</th><th style=\"text-align:right\">Amount</th></tr>";
  const row = (l) => `<tr><td>${esc(l.date)}</td><td>${esc(l.lrNo || "—")}</td><td>${esc(l.truckNo)}</td><td>${esc(l.diNo || "—")}</td><td>${esc(l.grNo || "—")}</td><td style="text-align:right">${esc(l.qty || "")}</td><td>${esc(l.status)}</td><td style="text-align:right">${fmt(l.amount)}</td></tr>`;
  const blocks = st.invoices.map((g) => `<div class="inv"><div class="ih"><span><b>Invoice ${esc(g.invoiceNo)}</b> <span class="mut">${g.invoiceDate ? "· " + esc(g.invoiceDate) : ""} · ${g.lines.length} DI${g.lines.length > 1 ? "s" : ""}</span></span><span class="amt">${fmt(g.subtotal)}</span></div><table>${head}${g.lines.map(row).join("")}</table></div>`).join("");
  const un = st.unbilled.length ? `<div class="inv"><div class="ih" style="border-left-color:#d97706;background:#fff7ed"><span><b>Not invoiced yet</b> <span class="mut">· ${st.unbilled.length} DI${st.unbilled.length > 1 ? "s" : ""}</span></span><span class="amt" style="color:#d97706">${fmt(st.totals.unbilledAmount)}</span></div><table>${head}${st.unbilled.map(row).join("")}</table></div>` : "";
  return `<style>
  body{font-family:'Segoe UI',Arial,sans-serif;font-size:11px;color:#111;margin:20px}
  table{width:100%;border-collapse:collapse;margin-bottom:6px;font-size:10px}
  th{background:#7c3aed;color:#fff;padding:5px 7px;text-align:left;border:1px solid #7c3aed;font-size:9px;text-transform:uppercase}
  td{padding:4px 7px;border:1px solid #e0e0e0}tr:nth-child(even){background:#f7f5fc}
  .inv{page-break-inside:avoid;margin-top:12px}.ih{display:flex;justify-content:space-between;border-left:4px solid #7c3aed;background:#f3effe;padding:6px 10px;font-size:13px}
  .mut{color:#888;font-size:10px}.amt{color:#16a34a;font-weight:800}.footer{margin-top:20px;font-size:9px;color:#aaa;border-top:1px solid #eee;padding-top:8px}
  @media print{*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}}</style>
  <div style="display:flex;align-items:center;gap:12px;margin-bottom:8px;padding-bottom:8px;border-bottom:2px solid #7c3aed">
  ${logo ? `<img src="${esc(logo)}" style="width:52px;height:52px;border-radius:8px;object-fit:cover"/>` : ""}
  <div><div style="font-size:7px;text-transform:uppercase;letter-spacing:2px;color:#7c3aed;font-weight:700">${esc(company)}</div>
  <div style="font-size:20px;font-weight:800;line-height:1.2">Statement — ${esc(partyName)}</div><div style="font-size:10px;color:#888">Generated ${esc(generated)}</div></div></div>
  ${filterSummary ? `<div style="background:#f7f5fc;border:1px solid #7c3aed44;border-radius:8px;padding:8px 12px;margin-bottom:12px;color:#555"><b>Filters applied:</b> ${esc(filterSummary)}</div>` : ""}
  <table style="width:auto;margin-bottom:12px"><tr><th>Invoices</th><th>DIs</th><th>Not invoiced</th><th style="text-align:right">Total</th></tr>
  <tr><td>${st.totals.invoices}</td><td>${st.totals.dis}</td><td>${fmt(st.totals.unbilledAmount)}</td><td style="text-align:right"><b>${fmt(st.totals.amount)}</b></td></tr></table>
  ${blocks}${un}<div class="footer">${esc(company)} · Party statement · ${esc(partyName)} · Generated ${esc(generated)}</div>`;
}
