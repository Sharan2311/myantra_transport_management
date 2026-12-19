// Run: node scripts/party_statement.test.mjs
import assert from "node:assert/strict";
import { normParty, partyOptions, matchesParty, buildPartyStatement, partyStatementHtml } from "../src/party_statement.js";
let k = 0; const t = (n, f) => { f(); k++; console.log("ok -", n); };

t("same party with different case/spacing is one party; display = most used spelling; unnamed counted apart", () => {
  const { list, noName } = partyOptions([{ partyName: "Sri Ram  Traders" }, { partyName: "SRI RAM TRADERS" }, { partyName: "Sri Ram Traders" }, { partyName: "Om Cement" }, { partyName: "" }, {}]);
  assert.equal(list.length, 2); assert.equal(list[0].name, "Sri Ram Traders"); assert.equal(list[0].count, 3); assert.equal(noName, 2);
  assert.equal(normParty("  Sri   RAM Traders "), "sri ram traders");
});
t("matchesParty: empty = everything, otherwise the same party only", () => {
  assert.equal(matchesParty({ partyName: "Om Cement" }, ""), true);
  assert.equal(matchesParty({ partyName: "OM  cement" }, "om cement"), true);
  assert.equal(matchesParty({ partyName: "Om Cement Ltd" }, "om cement"), false);   // no partial match: it is a different name
  assert.equal(matchesParty({ partyName: "" }, "om cement"), false);
});
const amt = (tr, d) => d.billedAmt || 0;
const g = (date, lr, rows) => ({ trip: { date, lrNo: lr, truckNo: "KA1" + lr }, rows });
t("statement: invoice by invoice with subtotals, DIs without an invoice last, grand total", () => {
  const st = buildPartyStatement([
    g("2026-12-02", "L2", [{ diNo: "D3", invoiceNo: "INV2", invoiceDate: "2026-12-10", billed: true, billedAmt: 500 }]),
    g("2026-12-01", "L1", [{ diNo: "D1", invoiceNo: "INV1", invoiceDate: "2026-12-05", billed: true, billedAmt: 1000 }, { diNo: "D2", invoiceNo: "INV1", invoiceDate: "2026-12-05", billed: true, billedAmt: 250 }, { diNo: "D9", billedAmt: 40 }]),
  ], amt);
  assert.deepEqual(st.invoices.map((i) => i.invoiceNo), ["INV1", "INV2"]);
  assert.equal(st.invoices[0].subtotal, 1250); assert.equal(st.invoices[0].lines.length, 2);
  assert.equal(st.unbilled.length, 1); assert.equal(st.unbilled[0].status, "Not Billed");
  assert.equal(st.totals.amount, 1790); assert.equal(st.totals.dis, 4); assert.equal(st.totals.unbilledAmount, 40); assert.equal(st.totals.invoices, 2);
  assert.equal(st.invoices[0].subtotal + st.invoices[1].subtotal + st.totals.unbilledAmount, st.totals.amount);   // nothing lost or counted twice
});
t("statement: empty input and invoice-number spacing", () => {
  assert.deepEqual(buildPartyStatement([], amt).totals, { invoices: 0, dis: 0, amount: 0, unbilledAmount: 0 });
  const st = buildPartyStatement([g("d", "L", [{ diNo: "a", invoiceNo: " X1 ", billedAmt: 1 }, { diNo: "b", invoiceNo: "X1", billedAmt: 2 }])], amt);
  assert.equal(st.invoices.length, 1); assert.equal(st.invoices[0].subtotal, 3);
});
t("html: names escaped, totals and every invoice present", () => {
  const st = buildPartyStatement([g("2026-12-01", "L1", [{ diNo: "D1", invoiceNo: "INV<1>", billed: true, billedAmt: 1000 }])], amt);
  const h = partyStatementHtml(st, { partyName: "A & B <Co>", company: "Co", fmt: (x) => "₹" + x, generated: "now" });
  assert.ok(h.includes("A &amp; B &lt;Co&gt;") && !h.includes("<Co>") && h.includes("Invoice INV&lt;1&gt;") && h.includes("₹1000") && h.includes("Statement —"));
});
console.log(k + " tests passed");
