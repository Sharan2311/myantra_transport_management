// Run: node scripts/diesel_insert_row.test.mjs — what is written when a diesel request is created.
import assert from "node:assert/strict";
import { dieselRequestInsertRow as row } from "../src/diesel_insert_row.js";
let k = 0; const t = (name, fn) => { fn(); k++; console.log("ok -", name); };
const base = { id: "a", indentNo: 5, truckNo: "KA32B1234", pumpId: "p", amount: 5000, dieselAmount: 5000, cashAmount: 0, requestedBy: "u", date: "2026-12-16", pin: "1234", createdBy: "u", createdAt: "t" };
t("a normal request is open with nothing confirmed", () => {
  const r = row({ ...base, status: "open", confirmedAmount: 99, confirmedBy: "x" });
  assert.equal(r.status, "open"); assert.deepEqual([r.confirmed_amount, r.confirmed_by, r.confirmed_at, r.confirmed_reason], [null, null, null, null]);
});
t("no status given -> open", () => assert.equal(row(base).status, "open"));
t("a statement-created request is written confirmed in the same insert", () => {
  const r = row({ ...base, status: "confirmed", confirmedAmount: 5000, confirmedBy: "owner", confirmedAt: "16/12/26", confirmedReason: "Reconciled from pump statement upload" });
  assert.deepEqual([r.status, r.confirmed_amount, r.confirmed_by, r.confirmed_at, r.confirmed_reason], ["confirmed", 5000, "owner", "16/12/26", "Reconciled from pump statement upload"]);
});
t("the rest of the row is unchanged", () => {
  const r = row(base);
  assert.deepEqual([r.id, r.indent_no, r.truck_no, r.pump_id, r.amount, r.diesel_amount, r.cash_amount, r.requested_by, r.date, r.pin, r.trip_id, r.lr_no, r.created_by, r.created_at], ["a", 5, "KA32B1234", "p", 5000, 5000, 0, "u", "2026-12-16", "1234", null, null, "u", "t"]);
});
t("full tank: full_tank is written only when set (a project without the column keeps working for normal requests)", () => {
  const base = { id: "a", indentNo: 5, truckNo: "KA32B1234", pumpId: "p1", amount: 0, dieselAmount: 0, cashAmount: 0, date: "2026-12-18", pin: "1234", status: "open", createdBy: "u", createdAt: "x" };
  assert.equal(row({ ...base, fullTank: true }).full_tank, true);
  assert.equal(row({ ...base, fullTank: true }).status, "open");
  assert.ok(!("full_tank" in row(base)));
  assert.ok(!("full_tank" in row({ ...base, fullTank: false })));
});
console.log(k + " tests passed");
