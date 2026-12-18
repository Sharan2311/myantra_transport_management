// Run: node scripts/diesel_full_tank.test.mjs
import assert from "node:assert/strict";
import { fullTankPending, validateCreate, createDieselPart, confirmError, canUseAmount, FULL_TANK_LABEL } from "../src/diesel_full_tank.js";
let k = 0; const t = (n, f) => { f(); k++; console.log("ok -", n); };

t("pending only while a full tank has no confirmed amount", () => {
  assert.equal(fullTankPending({ fullTank: true, confirmedAmount: null }), true);
  assert.equal(fullTankPending({ fullTank: true, confirmedAmount: 0 }), true);
  assert.equal(fullTankPending({ fullTank: true, confirmedAmount: 4000 }), false);
  assert.equal(fullTankPending({ fullTank: false, confirmedAmount: null, amount: 0 }), false);
  assert.equal(fullTankPending(null), false);
});
t("create: amount mode keeps every old rule", () => {
  const ok = { truck: "KA32B1234", mode: "amount", diesel: "5000", cash: "0", pumpId: "p1" };
  assert.equal(validateCreate(ok), "");
  assert.match(validateCreate({ ...ok, truck: "KA3" }), /complete truck number/);
  assert.match(validateCreate({ ...ok, diesel: "" }), /Diesel amount is required/);
  assert.match(validateCreate({ ...ok, diesel: "0" }), /greater than/);
  assert.match(validateCreate({ ...ok, cash: "" }), /Cash amount is required/);
  assert.match(validateCreate({ ...ok, pumpId: "" }), /Select a Petrol Pump/);
});
t("create: full tank needs no diesel amount but still truck, cash and pump", () => {
  const ok = { truck: "KA32B1234", mode: "full", diesel: "", cash: "0", pumpId: "p1" };
  assert.equal(validateCreate(ok), "");
  assert.match(validateCreate({ ...ok, truck: "KA3" }), /complete truck number/);
  assert.match(validateCreate({ ...ok, cash: "" }), /Cash amount is required/);
  assert.match(validateCreate({ ...ok, pumpId: "" }), /Select a Petrol Pump/);
});
t("full tank saves 0 diesel, even if an amount was typed before switching", () => {
  assert.equal(createDieselPart("full", "5000"), 0);
  assert.equal(createDieselPart("amount", "5000"), 5000);
  assert.equal(createDieselPart("amount", ""), 0);
});
t("confirm: full tank refused without a real amount, normal requests untouched", () => {
  const ft = { fullTank: true, indentNo: 2500 };
  assert.match(confirmError(ft, 0), /#2500 is a FULL TANK/);
  assert.match(confirmError(ft, ""), /FULL TANK/);
  assert.match(confirmError(ft, null), /FULL TANK/);
  assert.match(confirmError(ft, -5), /FULL TANK/);
  assert.equal(confirmError(ft, 4200), "");
  assert.equal(confirmError({ fullTank: false, indentNo: 1 }, 0), "");   // a normal request is not affected
});
t("attach / loan: blocked while pending, allowed once confirmed", () => {
  assert.equal(canUseAmount({ fullTank: true, confirmedAmount: null }), false);
  assert.equal(canUseAmount({ fullTank: true, confirmedAmount: 4200 }), true);
  assert.equal(canUseAmount({ fullTank: false, amount: 0 }), true);
});
t("label", () => assert.match(FULL_TANK_LABEL, /FULL TANK/));
console.log(k + " tests passed");
// ---- wiring checks: the save layer refuses, the routes check first ----
import fs from "node:fs";
{
  const db = fs.readFileSync(new URL("../src/db.js", import.meta.url), "utf8");
  const sv = db.slice(db.indexOf("saveDieselRequest: async (r) =>"), db.indexOf("saveDieselRequest: async (r) =>") + 500);
  assert.ok(sv.includes("r.fullTank") && sv.includes("confirmError(r, r.confirmedAmount)") && sv.includes("throw new Error(msg)"), "saveDieselRequest must refuse a confirmed/attached full tank without an amount");
  assert.ok(db.includes("fullTank: r.full_tank===true"), "rows must map full_tank");
  const app = fs.readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  const n = (app.match(/confirmError\(/g) || []).length;
  assert.ok(n >= 6, "every confirm route (pump PIN, receipt scan, review approve, bill match, 2 statement routes) must check confirmError; found " + n);
  const q = fs.readFileSync(new URL("../src/diesel_quick_logic.js", import.meta.url), "utf8");
  assert.ok(q.includes("fullTank: r.full_tank === true"));
  k++; console.log("ok - save layer refuses; all confirm routes check first");
}
console.log(k + " tests passed (with wiring)");
