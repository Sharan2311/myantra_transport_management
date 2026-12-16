// Run: node scripts/diesel_quick.test.mjs — rules of the fast /diesel request page.
import assert from "node:assert/strict";
import fs from "node:fs";
import { DIESEL_REQUEST_ROLES, canRequestDiesel, isQuickRoute, mapRequestRow, nextIndentFrom, pickPin, validateRequest, deductionWarning, loginFromRows } from "../src/diesel_quick_logic.js";
import { confirmedBlock, sameFormAlready } from "../src/diesel_create_guard.js";
let k = 0; const t = (name, fn) => { fn(); k++; console.log("ok -", name); };
t("roles that may request = roles with the diesel permission in App.jsx (no drift)", () => {
  const src = fs.readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  const block = src.slice(src.indexOf("const ROLES = {"), src.indexOf("const can = (user, p)"));
  const withDiesel = [...block.matchAll(/^\s{2}(\w+):\s*\{label:[^\n]*perms:\[([^\]]*)\]/gm)].filter((m) => m[2].split(",").map((s) => s.trim().replace(/"/g, "")).includes("diesel")).map((m) => m[1]).sort();
  assert.deepEqual([...DIESEL_REQUEST_ROLES].sort(), withDiesel);
});
t("role check: single, multi-role, view-only, none", () => {
  assert.equal(canRequestDiesel({ role: "fleet_manager,employee_self" }), true);
  assert.equal(canRequestDiesel({ role: "owner" }), true);
  assert.equal(canRequestDiesel({ role: "fleet_mgr_nd" }), false);   // diesel_view only
  assert.equal(canRequestDiesel({ role: "pump_operator" }), false);
  assert.equal(canRequestDiesel(null), false);
});
t("route: /diesel and /diesel/ only", () => { assert.ok(isQuickRoute("/diesel") && isQuickRoute("/diesel/")); assert.ok(!isQuickRoute("/") && !isQuickRoute("/diesel/x") && !isQuickRoute("/r/abc")); });
t("next indent: highest below 10000 + 1; none -> 1", () => { assert.equal(nextIndentFrom([{ indent_no: 2410 }, { indent_no: 99999 }]), 2411); assert.equal(nextIndentFrom([]), 1); });
t("pin: 4 digits, never an open pin of the same truck", () => {
  const rows = [{ truck_no: "KA32B1234", status: "open", pin: "1234" }, { truck_no: "KA32B1234", status: "attached", pin: "5555" }, { truck_no: "KA01X1111", status: "open", pin: "7777" }];
  const seq = [0.0, 0.0, 0.5]; let i = 0;   // 1000 -> ... first candidates
  const p = pickPin([{ truck_no: "KA32B1234", status: "open", pin: "1000" }], "ka32 b1234", () => seq[Math.min(i++, 2)]);
  assert.notEqual(p, "1000"); assert.match(p, /^\d{4}$/);
  assert.equal(pickPin(rows, "KA32B1234", () => 0.5).length, 4);
});
t("validation messages match the full form", () => {
  assert.match(validateRequest({ truck: "KA1", diesel: 1, cash: 0, pumpId: "p" }), /min 6/);
  assert.match(validateRequest({ truck: "KA32B1234", diesel: 0, cash: 0, pumpId: "p" }), /Diesel amount/);
  assert.match(validateRequest({ truck: "KA32B1234", diesel: 100, cash: "", pumpId: "p" }), /Cash amount/);
  assert.match(validateRequest({ truck: "KA32B1234", diesel: 100, cash: 0, pumpId: "" }), /Petrol Pump/);
  assert.equal(validateRequest({ truck: "KA32B1234", diesel: 100, cash: 0, pumpId: "p" }), "");
});
t("duplicate rules work on database rows mapped by the page", () => {
  const rows = [{ id: "a", indent_no: 5, truck_no: "KA32B1234", pump_id: "p1", status: "confirmed", loan_added: false, date: "2026-12-16", diesel_amount: 5000, cash_amount: 0 }].map(mapRequestRow);
  assert.equal(confirmedBlock(rows, "ka32b1234").indentNo, 5);
  const open = [{ id: "b", indent_no: 6, truck_no: "KA32B1234", pump_id: "p1", status: "open", date: "2026-12-16", diesel_amount: 5000, cash_amount: 0 }].map(mapRequestRow);
  assert.equal(sameFormAlready(open, { truckNo: "KA32B1234", pumpId: "p1", date: "2026-12-16", dieselAmount: 5000, cashAmount: 0 }).indentNo, 6);
});
t("deduction warning: none, loan, shortage", () => {
  assert.equal(deductionWarning(null), null);
  assert.equal(deductionWarning({ loan: 1000, loan_recovered: 1000 }), null);
  assert.deepEqual(deductionWarning({ loan: 5000, loan_recovered: 1000, deduct_per_trip: 500, shortage_owed: 300, shortage_recovered: 0, shortage_deduct_per_trip: 100 }), { loanBal: 4000, shortageBal: 300, loanDeduct: 500, shortageDeduct: 100 });
});

// ---- sign-in on /diesel (same rule as the main app's login) ----
{
  const rows = [{ id: "u1", name: "Ravi", username: "Ravi", pin: "1234", role: "operator", active: true, created_at: "x", assigned_clients: ["a"] },
                { id: "u2", name: "Off", username: "off", pin: "9999", role: "operator", active: false }];
  const ok = loginFromRows(rows, "1234");
  assert.equal(ok.user.username, "Ravi"); assert.equal(ok.user.role, "operator"); assert.deepEqual(ok.user.assignedClients, ["a"]);
  assert.equal(ok.user.assignedEmployeeId, "");
  assert.equal(loginFromRows(rows, "0000").error, "Wrong PIN. Try again.");
  assert.equal(loginFromRows([rows[1]], "9999").error, "Username not found. Check spelling.");   // inactive = cannot sign in
  assert.equal(loginFromRows([], "1234").error, "Username not found. Check spelling.");
  assert.equal(loginFromRows(null, "1").error, "Username not found. Check spelling.");
  k++;
}
console.log(k + " tests passed");
