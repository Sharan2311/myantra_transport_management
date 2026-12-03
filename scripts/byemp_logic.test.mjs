import assert from "node:assert/strict";
import { includeInByEmployee as inc, employeeStatement, statementHtml, tripBreakdown, balanceBreakdown } from "../src/byemp_logic.js";
const T = (o) => ({ balancePlain: 700, driverSettled: false, createdAt: "20/10/26, 10:00 am", ...o });
let n = 0; const t = (name, f) => { f(); n++; console.log("ok -", name); };
// RULE: employee balance = sum of balance of every trip placed. No cutoff date, no flags.
t("any trip with a balance is included, however old", () => assert.equal(inc(T({ createdAt: "01/01/25, 9:00 am" })), true));
t("settled trip that still owes is included", () => assert.equal(inc(T({ driverSettled: true })), true));
t("unsettled trip with no saved date is included", () => assert.equal(inc(T({ createdAt: undefined })), true));
t("trip with no balance is never included", () => { assert.equal(inc(T({ balancePlain: 0 })), false); assert.equal(inc(T({ balancePlain: 0, driverSettled: true })), false); });
t("rounding dust (less than half a paisa) is not a balance", () => { assert.equal(inc(T({ balancePlain: 3e-12 })), false); assert.equal(inc(T({ balancePlain: 0.004 })), false); assert.equal(inc(T({ balancePlain: 0.01 })), true); });
t("missing balance is not included", () => assert.equal(inc({}), false));

const trips = [
  { id: "a", lrNo: "L1", date: "2026-10-01", truckNo: "KA1", balancePlain: 1000, balance: 300, driverSettled: false, assignedEmpId: "e1" },
  { id: "b", lrNo: "L2", date: "2026-10-02", truckNo: "KA1", balancePlain: 500, balance: 500, driverSettled: true, assignedEmpId: "e1" },
  { id: "c", lrNo: "L3", date: "2026-10-03", truckNo: "KA2", balancePlain: 0, balance: 0, assignedEmpId: "e1" },
  { id: "d", lrNo: "L4", date: "2026-10-03", truckNo: "KA3", balancePlain: 900, balance: 900, assignedEmpId: "e2" },
];
t("statement lists every trip with balance for that employee and the total equals the sum of the rows", () => {
  const s = employeeStatement(trips, "e1");
  assert.equal(s.rows.length, 2);
  assert.equal(s.total, 1500);
  assert.equal(s.total, s.rows.reduce((x, r) => x + r.balance, 0));
  assert.equal(s.trips, 2);
  assert.equal(s.vehicles, 1);
  assert.equal(s.payable, 300);
  assert.equal(s.held, 700);
  assert.equal(s.settledOwed, 500);
  assert.equal(s.payable + s.held + s.settledOwed, s.total);
});
t("statement for an employee with nothing owed is empty", () => { const s = employeeStatement(trips, "zz"); assert.equal(s.total, 0); assert.equal(s.rows.length, 0); });
t("statement rows are oldest first", () => assert.deepEqual(employeeStatement(trips, "e1").rows.map(r => r.lrNo), ["L1", "L2"]));
t("statement html lists every LR, the total, history, and escapes the name", () => {
  const st = employeeStatement(trips, "e1");
  const h = statementHtml(st, { empName: "A<b>&Co", company: "M Yantra", date: "28/10/2026", history: [{ date: "2026-10-27", total: 1200, trips: 2 }] });
  assert.ok(h.includes("L1") && h.includes("L2") && !h.includes("L3") && !h.includes("L4"));
  assert.ok(h.includes("₹1,500"));
  assert.ok(h.includes("A&lt;b&gt;&amp;Co") && !h.includes("A<b>"));
  assert.ok(h.includes("2026-10-27") && h.includes("₹1,200"));
});

// ── One clear picture: Payable now + Not payable yet (pouch + trips to check) = Total ──
// Real shapes taken from Rachesh's trips (Kori, Dec 2026).
const real = [
  { id: "p1", lrNo: "SK611", truckNo: "K1", date: "2026-10-21", balancePlain: 700,  balance: 0,    driverSettled: true,  assignedEmpId: "r" }, // settled, only pouch left
  { id: "p2", lrNo: "SK643", truckNo: "K2", date: "2026-10-30", balancePlain: 1175, balance: 1175, driverSettled: true,  assignedEmpId: "r" }, // settled, payments short
  { id: "p3", lrNo: "SK645", truckNo: "K3", date: "2026-10-30", balancePlain: 1175, balance: 475,  driverSettled: true,  assignedEmpId: "r" }, // settled, pouch AND short
  { id: "p4", lrNo: "SK614", truckNo: "K4", date: "2026-10-22", balancePlain: 270,  balance: 0,    driverSettled: false, assignedEmpId: "r" }, // open, all held
  { id: "p5", lrNo: "SK667", truckNo: "K5", date: "2026-11-04", balancePlain: 2000, balance: 1000, driverSettled: false, assignedEmpId: "r" }, // open, half held
  { id: "p6", lrNo: "SK668", truckNo: "K6", date: "2026-11-04", balancePlain: 1000, balance: 1000, driverSettled: false, assignedEmpId: "r" }, // open, all payable
];
t("tripBreakdown: open trip, nothing held -> all payable", () => assert.deepEqual(tripBreakdown(real[5]), { payable: 1000, pouch: 0, check: 0 }));
t("tripBreakdown: open trip, part held -> payable + pouch", () => assert.deepEqual(tripBreakdown(real[4]), { payable: 1000, pouch: 1000, check: 0 }));
t("tripBreakdown: open trip, all held -> nothing payable", () => assert.deepEqual(tripBreakdown(real[3]), { payable: 0, pouch: 270, check: 0 }));
t("tripBreakdown: settled trip with only pouch left -> pouch, no check", () => assert.deepEqual(tripBreakdown(real[0]), { payable: 0, pouch: 700, check: 0 }));
t("tripBreakdown: settled trip whose payments are short -> check", () => assert.deepEqual(tripBreakdown(real[1]), { payable: 0, pouch: 0, check: 1175 }));
t("tripBreakdown: settled trip with pouch and short -> both", () => assert.deepEqual(tripBreakdown(real[2]), { payable: 0, pouch: 700, check: 475 }));
t("tripBreakdown: a settled trip is never payable", () => assert.equal(tripBreakdown({ ...real[1], balance: 5000 }).payable, 0));
t("tripBreakdown: balance larger than the plain balance cannot exceed it", () => { const b = tripBreakdown({ balancePlain: 500, balance: 900, driverSettled: false }); assert.equal(b.payable + b.pouch + b.check, 500); });
t("tripBreakdown: missing numbers give zeros", () => assert.deepEqual(tripBreakdown({}), { payable: 0, pouch: 0, check: 0 }));
t("balanceBreakdown: payable + pouch + check always equals the total", () => {
  const b = balanceBreakdown(real);
  assert.equal(b.total, 6320);
  assert.equal(b.payable, 2000);
  assert.equal(b.pouch, 2670);
  assert.equal(b.check, 1650);
  assert.equal(b.notPayable, 4320);
  assert.equal(b.payable + b.pouch + b.check, b.total);
  assert.equal(b.payable + b.notPayable, b.total);
});
t("balanceBreakdown: counts trips in each part", () => {
  const b = balanceBreakdown(real);
  assert.equal(b.trips, 6); assert.equal(b.payableTrips, 2); assert.equal(b.pouchTrips, 4); assert.equal(b.checkTrips.length, 2);
});
t("balanceBreakdown: flagged trips list the LR, vehicle, date and amount, oldest first", () => {
  const b = balanceBreakdown(real);
  assert.deepEqual(b.checkTrips.map(x => [x.lrNo, x.truckNo, x.date, x.amount]), [["SK643", "K2", "2026-10-30", 1175], ["SK645", "K3", "2026-10-30", 475]]);
});
t("balanceBreakdown: a trip with a balance of zero is ignored", () => { const b = balanceBreakdown([...real, { id: "z", balancePlain: 0, balance: 0, driverSettled: true }]); assert.equal(b.trips, 6); assert.equal(b.total, 6320); });
t("balanceBreakdown: empty input gives zeros", () => assert.deepEqual(balanceBreakdown([]), { trips: 0, total: 0, payable: 0, pouch: 0, check: 0, notPayable: 0, payableTrips: 0, pouchTrips: 0, checkTrips: [] }));
t("balanceBreakdown: money is rounded to paise, no float dust", () => { const b = balanceBreakdown([{ id: "x", lrNo: "A", balancePlain: 1016.7, balance: 316.7, driverSettled: true }, { id: "y", lrNo: "B", balancePlain: 0.1 + 0.2, balance: 0.3, driverSettled: false }]); assert.equal(b.total, 1017); assert.equal(b.check, 316.7); assert.equal(b.pouch, 700); assert.equal(b.payable, 0.3); });
t("statement carries the new parts and they add up to the total", () => {
  const s = employeeStatement(real, "r");
  assert.equal(s.pouch, 2670); assert.equal(s.check, 1650); assert.equal(s.notPayable, 4320);
  assert.equal(s.payable + s.pouch + s.check, s.total);
  assert.deepEqual(s.checkTrips.map(x => x.lrNo), ["SK643", "SK645"]);
});
t("statement html shows Payable now / Not payable yet / flagged trips, and not the old wording", () => {
  const h = statementHtml(employeeStatement(real, "r"), { empName: "R", company: "K", date: "03/12/2026" });
  assert.ok(h.includes("Payable now") && h.includes("Not payable yet") && h.includes("Pouch held until release") && h.includes("Check payments"));
  assert.ok(h.includes("SK643") && h.includes("SK645"));
  assert.ok(!h.includes("Marked settled but still owed"));
});
t("floating-point dust on a settled trip is not flagged (real SK748 / SK702 shape)", () => {
  assert.deepEqual(tripBreakdown({ balancePlain: 1000.00000000000073, balance: 0.00000000000073, driverSettled: true }), { payable: 0, pouch: 1000, check: 0 });
  assert.equal(balanceBreakdown([{ id: "s", lrNo: "SK748", balancePlain: 1000.00000000000073, balance: 0.00000000000073, driverSettled: true }]).checkTrips.length, 0);
});
console.log(n + " tests passed");
