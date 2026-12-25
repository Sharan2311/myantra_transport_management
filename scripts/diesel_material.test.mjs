// Run: node scripts/diesel_material.test.mjs
import assert from "node:assert/strict";
import { isMurumDiesel, cementOnly, murumOnly, materialLabel } from "../src/diesel_material.js";
import { dieselRequestInsertRow } from "../src/diesel_insert_row.js";
let k = 0; const t = (n, f) => { f(); k++; console.log("ok -", n); };

t("a request is murum only when material says so", () => {
  assert.equal(isMurumDiesel({ material: "murum" }), true);
  assert.equal(isMurumDiesel({ material: "Murum " }), true);
  assert.equal(isMurumDiesel({ material: "" }), false);
  assert.equal(isMurumDiesel({}), false);
  assert.equal(isMurumDiesel(null), false);
});
t("cementOnly drops murum and keeps old rows (no material) untouched", () => {
  const a = { id: "1" }, b = { id: "2", material: "murum" }, c = { id: "3", material: "" };
  assert.deepEqual(cementOnly([a, b, c]).map(r => r.id), ["1", "3"]);
  assert.deepEqual(murumOnly([a, b, c]).map(r => r.id), ["2"]);
  assert.deepEqual(cementOnly(null), []);
});
t("label", () => { assert.equal(materialLabel({ material: "murum" }), "Murum"); assert.equal(materialLabel({}), "Cement"); });
t("insert row writes material only for murum", () => {
  const base = { id: "x", indentNo: 5, truckNo: "KA1", date: "2026-12-26", pin: "1", status: "open", createdBy: "u", createdAt: "n" };
  assert.equal("material" in dieselRequestInsertRow(base), false);
  assert.equal("material" in dieselRequestInsertRow({ ...base, material: "cement" }), false);
  assert.equal(dieselRequestInsertRow({ ...base, material: "murum" }).material, "murum");
});
import { canAddToLoan, canCloseNoLoan, unattachedConfirmed } from "../src/diesel_loan.js";
import { isFreshConfirmed, decideAttach, eligibleTrips } from "../src/diesel_autoattach.js";
import { findDieselDuplicates } from "../src/diesel_dupes.js";
const conf = { id: "m1", status: "confirmed", truckNo: "KA32B1234", date: "2026-12-26", amount: 5000, remark: "x", material: "murum", confirmedAt: "26/12/26, 10:00 am" };
const trip = { id: "t1", truckNo: "KA32B1234", type: "outbound", date: "2026-12-26", qty: 30, givenRate: 1000 };
t("murum fill is never offered to a loan, a close, an unattached list, auto-attach or a cement trip", () => {
  assert.notEqual(canAddToLoan(conf), "");
  assert.notEqual(canCloseNoLoan(conf), "");
  assert.equal(unattachedConfirmed([conf]).length, 0);
  assert.equal(isFreshConfirmed(conf, Date.parse("2026-12-26T05:00:00Z")), false);
  assert.equal(decideAttach(conf, { trips: [trip], driverPays: [], paymentRequests: [] }).action, "skip");
  assert.deepEqual(eligibleTrips(conf, [trip], [], []), []);
});
t("the same fill without material still behaves as cement (nothing changed for old rows)", () => {
  const c = { ...conf, material: "" };
  assert.equal(canAddToLoan(c), "");
  assert.equal(unattachedConfirmed([c]).length, 1);
  assert.equal(decideAttach(c, { trips: [trip], driverPays: [], paymentRequests: [] }).action, "attach");
  assert.equal(eligibleTrips(c, [trip], [], []).length, 1);
});
t("duplicate finder ignores murum fills (a daily fill of the same amount is normal)", () => {
  const a = { id: "a", status: "attached", truckNo: "KA1", date: "2026-12-26", amount: 5000, material: "murum" };
  const b = { id: "b", status: "confirmed", truckNo: "KA1", date: "2026-12-26", amount: 5000, material: "murum" };
  const r = findDieselDuplicates([a, b], []);
  assert.equal(r.deletable.length + r.review.length + r.blocked.length, 0);
});
import { createBlock } from "../src/diesel_create_guard.js";
t("create guard: cement and murum never block each other; a confirmed murum fill blocks nothing", () => {
  const cemOpen = { id: "c", status: "open", truckNo: "KA 1", indentNo: 1 };
  const murConf = { id: "m", status: "confirmed", truckNo: "KA1", indentNo: 2, material: "murum" };
  const murOpen = { id: "o", status: "open", truckNo: "KA1", indentNo: 3, material: "murum" };
  assert.equal(createBlock([murConf, murOpen], "KA1", ""), null);
  assert.equal(createBlock([cemOpen], "KA1", "murum"), null);
  assert.equal(createBlock([murConf], "KA1", "murum"), null);
  assert.equal(createBlock([murOpen], "KA1", "murum")?.kind, "open");
  assert.equal(createBlock([cemOpen], "KA1", "")?.kind, "open");
  assert.equal(createBlock([cemOpen], "KA1")?.kind, "open");
});
console.log(`${k} passed`);
