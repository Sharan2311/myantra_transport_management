// Run: node scripts/employee_cover.test.mjs — covering a negative trip from the employee's other trips.
import assert from "node:assert/strict";
import { coverCandidates, allocateCover, suggestSelection, coverNote, coverPayRows, needAfterEmployee, xdExcess, addEmployeeCover } from "../src/employee_cover.js";
import { tripBalancePlain } from "../src/trip_balance.js";
import { mergeCover, coverText, coverNegativeNet } from "../src/negative_net.js";
let k = 0; const t = (name, fn) => { fn(); k++; console.log("ok -", name); };
const trip = (o) => ({ id: "x", assignedEmpId: "E1", qty: 10, givenRate: 1000, advance: 0, tafal: 0, dieselEstimate: 0, shortage: 0, shortageRecovery: 0, loanRecovery: 0, date: "2026-12-01", ...o });

t("balance: gross less deductions less paid, pouch ignored, never below 0", () => {
  assert.equal(tripBalancePlain(trip({ tafal: 100, dieselEstimate: 3000, pouchBalance: 700 }), 2000), 4900);
  assert.equal(tripBalancePlain(trip({ dieselEstimate: 20000 }), 0), 0);
  assert.equal(tripBalancePlain(trip({ qty: 0, diLines: [{ qty: 4, givenRate: 900 }, { qty: 6, givenRate: 1000 }] }), 0), 9600);
});
t("balance matches the old Driver Pay formula on a spread of trips", () => {
  const old = (x, paid) => { const g = (x.diLines && x.diLines.length > 1) ? x.diLines.reduce((s, d) => s + (d.qty || 0) * (d.givenRate || 0), 0) : (x.qty || 0) * (x.givenRate || 0);
    const d = (x.advance || 0) + (x.tafal || 0) + (x.dieselEstimate || 0) + ((x.shortage || 0) * (x.givenRate || 0)) + (x.shortageRecovery || 0) + (x.loanRecovery || 0);
    return Math.max(0, Math.max(0, g - d) - paid); };
  for (const o of [{}, { advance: 500, tafal: 100 }, { shortage: 0.2, shortageRecovery: 150 }, { loanRecovery: 700, dieselEstimate: 9000 }, { diLines: [{ qty: 3, givenRate: 919 }, { qty: 7, givenRate: 1000 }] }])
    for (const paid of [0, 1000, 99999]) assert.equal(tripBalancePlain(trip(o), paid), old(trip(o), paid));
});
const trips = [trip({ id: "A", lrNo: "L1", date: "2026-11-01", dieselEstimate: 2000 }), trip({ id: "B", lrNo: "L2", date: "2026-11-05" }), trip({ id: "C", lrNo: "L3", assignedEmpId: "E2" }), trip({ id: "N", lrNo: "L9" })];
const pays = [{ tripId: "B", amount: 9990 }];
t("candidates: same employee, not the negative trip, with a balance (even a small one), oldest first", () => {
  const c = coverCandidates(trips, pays, "E1", "N");
  assert.deepEqual(c.map((x) => [x.id, x.balance]), [["A", 8000], ["B", 10]]);   // C is another employee; N is the negative trip
  assert.equal(coverCandidates(trips, [], "", "N").length, 0);
  assert.equal(coverCandidates(trips, [{ tripId: "A", amount: 8000 }], "E1", "N").some((x) => x.id === "A"), false);
});
const cands = [{ id: "A", lrNo: "L1", truckNo: "K", balance: 300 }, { id: "B", lrNo: "L2", truckNo: "K", balance: 500 }, { id: "C", lrNo: "L3", truckNo: "K", balance: 900 }];
t("allocate: oldest selected first, last trip partly used", () => {
  const r = allocateCover(cands, ["A", "B", "C"], 700);
  assert.deepEqual(r.allocs.map((a) => [a.id, a.amount, a.part]), [["A", 300, false], ["B", 400, true]]);
  assert.equal(r.total, 700); assert.equal(r.left, 0);
});
t("allocate: only selected trips; not enough -> left shows what is missing", () => {
  const r = allocateCover(cands, ["A"], 700);
  assert.deepEqual([r.total, r.left], [300, 400]);
});
t("suggest: oldest first until covered", () => {
  assert.deepEqual(suggestSelection(cands, 700), ["A", "B"]);
  assert.deepEqual(suggestSelection(cands, 1), ["A"]);
});
t("payment rows: no UTR, note names the negative trip, one per used trip", () => {
  let n = 0;
  const rows = coverPayRows(allocateCover(cands, ["A", "B"], 700).allocs, { negLrNo: "SKLC9", empName: "Shakil", by: "owner", today: "2026-12-16", now: "n", newId: () => "id" + ++n });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => [r.tripId, r.amount, r.utr, r.notes]), [["A", 300, "", "Used to cover excess diesel of LR SKLC9"], ["B", 400, "", "Used to cover excess diesel of LR SKLC9"]]);
  assert.equal(coverNote("X"), "Used to cover excess diesel of LR X");
});
t("a payment row with a blank UTR and this note is not read as a reference by the DB rule (note not 9+ digits)", () => {
  assert.ok(!/^[0-9]{9,}$/.test(coverNote("123456789")));
});
t("saved on the trip: totals add up across edits, tafal/pouch history kept", () => {
  const cut = coverNegativeNet({ net: -1000, tafal: 100, pouch: 700 });
  let nc = mergeCover(null, cut, { by: "o", at: "t" });
  nc = addEmployeeCover(nc, [{ lrNo: "L1", amount: 150 }, { lrNo: "L2", amount: 50 }], { by: "o", at: "t2" });
  assert.deepEqual([nc.tafalCut, nc.pouchCut, nc.short, nc.employeeCovered], [100, 700, 200, 200]);
  assert.equal(coverText(nc), "Net was negative: tafal reduced by ₹100, pouch reduced by ₹700, ₹200 taken from the employee's other trips (LR L1 ₹150, LR L2 ₹50); trip now covered");
  const again = mergeCover(nc, coverNegativeNet({ net: -200, tafal: 0, pouch: 0 }), { by: "o", at: "t3" });
  assert.equal(again, nc);   // nothing more cut: record untouched
});
t("a later edit does not ask for the same shortfall twice", () => {
  assert.equal(needAfterEmployee(200, { employeeCovered: 200 }), 0);
  assert.equal(needAfterEmployee(260, { employeeCovered: 200 }), 60);
  assert.equal(needAfterEmployee(200, null), 200);
});
t("wallet debit (xd) = negative less what other trips covered", () => {
  assert.equal(xdExcess(-200, { employeeCovered: 200 }), 0);
  assert.equal(xdExcess(-260, { employeeCovered: 200 }), 60);
  assert.equal(xdExcess(-200, null), 200);
  assert.equal(xdExcess(50, { employeeCovered: 200 }), 0);
});
t("text: still short when only part is covered", () => {
  assert.ok(coverText({ tafalCut: 0, pouchCut: 0, short: 300, employeeCovered: 100, employeeFrom: [{ lrNo: "L1", amount: 100 }] }).endsWith("still short ₹200"));
});
console.log(k + " tests passed");
