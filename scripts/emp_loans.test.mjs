import assert from "node:assert/strict";
import { employeeLoanBook, tripEmployeeFor, resolveEmpId, employeesForTruck } from "../src/emp_loans_logic.js";
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok -", name); };
const emps = [{ id: "E1", name: "A", linkedTrucks: ["ka16c8506"] }, { id: "E2", name: "B", linkedTrucks: ["KA28AA9259", "KA99X1"] }, { id: "E3", name: "C", linkedTrucks: ["KA99X1"] }];
const v1 = { id: "v1", truckNo: "KA16C8506", loan: 50000, loanTxns: [
  { id: "r1", type: "recovery", date: "2026-09-30", amount: 5000 },
  { id: "g1", type: "given", date: "2026-11-01", amount: 30000, empId: "E2" },
  { id: "r2", type: "recovery", date: "2026-11-15", amount: 5000 } ] };
t("truck match is case-insensitive; ambiguous truck has no single owner", () => {
  assert.equal(employeesForTruck(emps, "KA16C8506").length, 1);
  assert.equal(resolveEmpId({}, { truckNo: "KA99X1" }, emps), null);
  assert.equal(resolveEmpId({ empId: "E3" }, { truckNo: "KA99X1" }, emps), "E3");
  assert.equal(resolveEmpId({ empId: "GONE" }, { truckNo: "KA16C8506" }, emps), "E1");
});
t("opening balance is oldest and recovered first; explicit link wins", () => {
  const b = employeeLoanBook([v1], emps);
  assert.equal(b.byEmp.E1.loans.given, 20000);      // opening 50000-30000
  assert.equal(b.byEmp.E1.loans.recovered, 10000);  // both recoveries eat opening first
  assert.equal(b.byEmp.E1.loans.balance, 10000);
  assert.equal(b.byEmp.E2.loans.given, 30000);
  assert.equal(b.byEmp.E2.loans.balance, 30000);
});
t("employee totals add up to vehicle stored loan minus recovered", () => {
  const b = employeeLoanBook([v1], emps);
  const bal = b.byEmp.E1.loans.balance + b.byEmp.E2.loans.balance;
  assert.equal(bal, 50000 - 10000);
});
t("no link and ambiguous truck -> not linked, never lost", () => {
  const v = { id: "v2", truckNo: "KA99X1", loan: 8000, loanTxns: [] };
  const b = employeeLoanBook([v], emps);
  assert.equal(b.unlinked.loanBalance, 8000);
  assert.equal(Object.keys(b.byEmp).length, 0);
});
t("over-recovery is reported, not hidden or negative", () => {
  const v = { id: "v3", truckNo: "KA16C8506", loan: 1000, loanTxns: [{ id: "r", type: "recovery", date: "2026-01-01", amount: 3000 }] };
  const b = employeeLoanBook([v], emps);
  assert.equal(b.byEmp.E1.loans.balance, 0);
  assert.equal(b.overRecovered[0].amount, 2000);
});
t("entries bigger than stored loan: entries counted, mismatch flagged", () => {
  const v = { id: "v4", truckNo: "KA16C8506", loan: 100, loanTxns: [{ id: "g", type: "given", date: "2026-01-01", amount: 500 }] };
  const b = employeeLoanBook([v], emps);
  assert.equal(b.byEmp.E1.loans.given, 500);
  assert.equal(b.mismatches[0].amount, 400);
});
t("auto 'loan' entries count as given; shortages kept separate with own link", () => {
  const v = { id: "v5", truckNo: "KA28AA9259", loan: 300, loanTxns: [{ id: "l", type: "loan", date: "2026-02-01", amount: 300, lrNo: "X1" }],
    shortageOwed: 700, shortageTxns: [{ id: "s", type: "shortage", date: "2026-02-02", amount: 700, empId: "E3" }, { id: "sr", type: "recovery", date: "2026-02-03", amount: 200 }] };
  const b = employeeLoanBook([v], emps);
  assert.equal(b.byEmp.E2.loans.given, 300);
  assert.equal(b.byEmp.E3.shortages.balance, 500);
  assert.equal(b.byEmp.E3.loans.given, 0);
});
t("FIFO across two loans", () => {
  const v = { id: "v6", truckNo: "KA16C8506", loan: 300, loanTxns: [
    { id: "a", type: "given", date: "2026-01-01", amount: 100 }, { id: "b", type: "given", date: "2026-02-01", amount: 200 },
    { id: "r", type: "recovery", date: "2026-03-01", amount: 150 }] };
  const items = employeeLoanBook([v], emps).byEmp.E1.loans.items;
  assert.deepEqual(items.map((i) => [i.recovered, i.balance]), [[100, 0], [50, 150]]);
});
console.log(n + " tests passed");
{
  const v = { id: "v7", truckNo: "KA16C8506", loan: 300, loanTxns: [
    { id: "a", type: "given", date: "2026-01-01", amount: 100 },
    { id: "o", type: "given", date: "", amount: 200, opening: true, empId: "E2" },
    { id: "r", type: "recovery", date: "2026-03-01", amount: 200 }] };
  const b = employeeLoanBook([v], emps);
  assert.equal(b.byEmp.E2.loans.balance, 0);   // linked opening entry stays oldest, repaid first
  assert.equal(b.byEmp.E1.loans.balance, 100);
  console.log("ok - linked opening entry stays oldest");
}
{
  const v = { id: "v8", truckNo: "KA99X1", loan: 900, loanTxns: [] };
  const trips = [
    { truckNo: "ka99x1", date: "2026-01-01", assignedEmpId: "E2" }, { truckNo: "KA99X1", date: "2026-01-05", assignedEmpId: "E2" },
    { truckNo: "KA99X1", date: "2026-02-01", assignedEmpId: "E3" }, { truckNo: "KA99X1", date: "2026-03-01", assignedEmpId: "GONE" }, { truckNo: "OTHER", date: "2026-04-01", assignedEmpId: "E2" }];
  assert.equal(tripEmployeeFor(trips, emps, "KA99X1"), "E3");           // most recent valid trip wins over more trips
  const b = employeeLoanBook([v], emps, trips);
  assert.equal(b.byEmp.E3.loans.balance, 900);
  assert.equal(b.byEmp.E3.loans.items[0].viaTrips, true);
  assert.equal(employeeLoanBook([v], emps, []).unlinked.loanBalance, 900);   // no trips -> still not linked
  // explicit link and single linked-truck employee still beat the trips rule
  assert.equal(employeeLoanBook([{ ...v, loanTxns: [{ id: "g", type: "given", date: "2026-01-01", amount: 900, empId: "E2" }] }], emps, trips).byEmp.E2.loans.balance, 900);
  const v9 = { id: "v9", truckNo: "KA16C8506", loan: 50, loanTxns: [] };
  assert.equal(employeeLoanBook([v9], emps, [{ truckNo: "KA16C8506", date: "2026-05-01", assignedEmpId: "E3" }]).byEmp.E1.loans.balance, 50);
  console.log("ok - trips rule: most recent trip's employee, after explicit and linked-truck");
}
