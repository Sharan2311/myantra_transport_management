// Run: node scripts/utr_anywhere.test.mjs — a UTR used anywhere is refused, and the message says where.
import assert from "node:assert/strict";
import { UTR_SOURCES, describeUses, keepExact, utrUsedMessage } from "../src/utr_anywhere.js";
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok -", name); };
const src = (table) => UTR_SOURCES.find((s) => s.table === table);
t("every table that stores a payment reference is covered", () => {
  for (const tb of ["mye_driver_payments", "mye_pump_payments", "mye_expenses", "mye_gypsum_payments", "mye_cash_transfers", "mye_husk_payments", "mye_husk_loans"]) assert.ok(src(tb), tb);
});
t("Shree-side tables are not in the list (one Shree UTR legitimately covers many LRs / the GST release)", () => {
  for (const tb of ["mye_payments", "mye_gst_releases", "mye_trips", "mye_advice_drafts"]) assert.ok(!src(tb), tb);
});
t("keepExact ignores case and spaces, and rows of the same entry", () => {
  const rows = [{ id: "a", utr: "abc 123" }, { id: "b", utr: "ABC124" }, { id: "c", utr: "ABC123" }];
  assert.deepEqual(keepExact(" ABC123 ", src("mye_pump_payments"), rows, new Set(["c"])).map((r) => r.id), ["a"]);
});
t("message names the place, the LR/truck/amount/date", () => {
  const uses = describeUses([{ source: src("mye_driver_payments"), row: { lr_no: "SKLC4821", truck_no: "AP16TY4593", amount: 5000, date: "2026-12-12", paid_to: "Venkatesh" } }]);
  const m = utrUsedMessage("ABC123", uses);
  for (const s of ["ABC123", "Driver payment", "LR SKLC4821", "AP16TY4593", "₹5,000", "2026-12-12", "Venkatesh"]) assert.ok(m.includes(s), s);
});
t("pump payment and expense are described in their own words", () => {
  const m = utrUsedMessage("X1", describeUses([
    { source: src("mye_pump_payments"), row: { amount: 380000, date: "2026-12-05" } },
    { source: src("mye_expenses"), row: { label: "Tyres", category: "Vehicle", amount: 1200, date: "2026-12-06" } }]));
  assert.ok(m.includes("Pump payment — ₹3,80,000, 2026-12-05") && m.includes("Expense — Tyres, Vehicle, ₹1,200"));
});
t("no uses -> no message", () => assert.equal(utrUsedMessage("X", []), ""));
t("long lists are cut with a count", () => {
  const u = Array.from({ length: 8 }, (_, i) => ({ where: "Driver payment", detail: "LR " + i }));
  assert.ok(utrUsedMessage("X", u).includes("and 3 more"));
});
console.log(n + " tests passed");
