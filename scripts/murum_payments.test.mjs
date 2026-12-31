// Run: node scripts/murum_payments.test.mjs
import assert from "node:assert/strict";
import * as P from "../src/murum_payments.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

const owners = [{ id: "O1", name: "Ravi" }, { id: "O2", name: "Suresh" }];
const vehicles = [{ id: "V1", truckNo: "KA28AA3851", ownerId: "O1" }, { id: "V2", truckNo: "KA28AB1111", ownerId: "O2" }];
const payees = [{ id: "PM", name: "Landowner", active: true }];
const companies = [{ id: "CO", name: "Shree Infra", active: true }];
const trip = (id, date, vehicleId, ownerAmount, extra = {}) => ({ id, entryDate: date, vehicleId, ownerAmount, companyId: "CO", contractId: "K1", companyAmount: ownerAmount * 2, tons: 40, invoiceId: "", ...extra });
const ctx = (over = {}) => ({ owners, vehicles, payees, companies, payments: [], trips: [], allocs: [], invoices: [], today: "2026-12-30", id: "P1", user: "Sharan", at: "now", ts: 9, ...over });
const base = { kind: "owner_paid", date: "2026-12-26", ownerId: "O1", vehicleId: "", payeeId: "", head: "", companyId: "", amount: "5000", deduction: "", deductionReason: "", mode: "UPI", reference: "UTR111", note: "" };

t("owner payment: owner, amount and date are needed; a vehicle must belong to that owner", () => {
  assert.equal(P.paymentProblem(base, ctx()), "");
  assert.match(P.paymentProblem({ ...base, amount: "0" }, ctx()), /amount/i);
  assert.match(P.paymentProblem({ ...base, amount: "x" }, ctx()), /amount/i);
  assert.match(P.paymentProblem({ ...base, ownerId: "" }, ctx()), /owner/i);
  assert.match(P.paymentProblem({ ...base, date: "" }, ctx()), /date/i);
  assert.match(P.paymentProblem({ ...base, date: "2027-03-01" }, ctx()), /future/i);
  assert.equal(P.paymentProblem({ ...base, vehicleId: "V1" }, ctx()), "");
  assert.match(P.paymentProblem({ ...base, vehicleId: "V2" }, ctx()), /does not belong/i);
});
t("a vehicle that changed owner can still be paid for the earlier owner's period", () => {
  const history = [{ vehicleId: "V1", ownerId: "O2", fromDate: "", toDate: "2026-12-27" }, { vehicleId: "V1", ownerId: "O1", fromDate: "2026-12-28", toDate: "" }];
  assert.equal(P.paymentProblem({ ...base, ownerId: "O2", vehicleId: "V1" }, ctx({ vehicleOwners: history })), "");     // V1 is O1's now, was O2's before
  assert.equal(P.paymentProblem({ ...base, ownerId: "O1", vehicleId: "V1" }, ctx({ vehicleOwners: history })), "");
  assert.match(P.paymentProblem({ ...base, ownerId: "O2", vehicleId: "V1" }, ctx()), /does not belong/i);              // no history: only the current owner
  assert.deepEqual(P.vehiclesOfOwner("O2", vehicles, history).map(v => v.id), ["V1", "V2"]);
  assert.deepEqual(P.vehiclesOfOwner("O1", vehicles, []).map(v => v.id), ["V1"]);
});
t("payee payment: payee and head are needed", () => {
  const v = { ...base, kind: "payee_paid", ownerId: "", payeeId: "PM", head: "material" };
  assert.equal(P.paymentProblem(v, ctx()), "");
  assert.match(P.paymentProblem({ ...v, payeeId: "" }, ctx()), /payee/i);
  assert.match(P.paymentProblem({ ...v, head: "" }, ctx()), /material, loading or royalty/i);
  assert.match(P.paymentProblem({ ...v, head: "diesel" }, ctx()), /material, loading or royalty/i);
});
t("company receipt: company needed; a deduction needs a reason; a deduction cannot be negative", () => {
  const v = { ...base, kind: "company_received", ownerId: "", companyId: "CO", amount: "100000" };
  assert.equal(P.paymentProblem(v, ctx()), "");
  assert.match(P.paymentProblem({ ...v, companyId: "" }, ctx()), /company/i);
  assert.match(P.paymentProblem({ ...v, deduction: "500" }, ctx()), /reason/i);
  assert.equal(P.paymentProblem({ ...v, deduction: "500", deductionReason: "Moisture" }, ctx()), "");
  assert.match(P.paymentProblem({ ...v, deduction: "-5", deductionReason: "x" }, ctx()), /deduction/i);
});
t("a reference (UTR) is used once: spaces and case ignored, the payment being edited is ignored", () => {
  const prev = [{ id: "OLD", kind: "owner_paid", reference: "utr 111", amount: 3000, date: "2026-12-20" }];
  assert.match(P.paymentProblem(base, ctx({ payments: prev })), /already recorded/i);
  assert.equal(P.paymentProblem(base, ctx({ payments: prev, id: "OLD" })), "");
  assert.equal(P.paymentProblem({ ...base, reference: "" }, ctx({ payments: [{ id: "X", reference: "" }] })), "");
});
t("buildPayment keeps only the fields of its kind", () => {
  const o = P.buildPayment({ ...base, vehicleId: "V1", amount: "5,000.50", payeeId: "ZZ", head: "material", companyId: "CO", deduction: "9" }, ctx());
  assert.deepEqual([o.kind, o.ownerId, o.vehicleId, o.amount, o.payeeId, o.head, o.companyId, o.deduction], ["owner_paid", "O1", "V1", 5000.5, "", "", "", 0]);
  assert.equal(o.createdBy, "Sharan"); assert.equal(o.reference, "UTR111"); assert.equal(o.id, "P1");
  const c = P.buildPayment({ ...base, kind: "company_received", ownerId: "O1", companyId: "CO", amount: "1000", deduction: "50", deductionReason: " TDS " }, ctx());
  assert.deepEqual([c.ownerId, c.companyId, c.deduction, c.deductionReason], ["", "CO", 50, "TDS"]);
  const p = P.buildPayment({ ...base, kind: "payee_paid", payeeId: "PM", head: "royalty" }, ctx());
  assert.deepEqual([p.ownerId, p.payeeId, p.head], ["", "PM", "royalty"]);
});

// ── pinning a payment to trips ──
const trips = [trip("T1", "2026-12-20", "V1", 5200), trip("T2", "2026-12-21", "V1", 5200), trip("T3", "2026-12-22", "V1", 5200), trip("T4", "2026-12-22", "V2", 5200)];
t("auto split: oldest chosen trip first, each up to what is still unpaid on it, the rest stays on account", () => {
  const r = P.suggestAllocs(["T3", "T1", "T2"], 12000, trips, []);
  assert.deepEqual(r.map(x => [x.tripId, x.amount]), [["T1", 5200], ["T2", 5200], ["T3", 1600]]);
  const earlier = [{ paymentId: "OLD", tripId: "T1", amount: 5200 }, { paymentId: "OLD", tripId: "T2", amount: 1000 }];
  assert.deepEqual(P.suggestAllocs(["T1", "T2", "T3"], 6000, trips, earlier).map(x => [x.tripId, x.amount]), [["T2", 4200], ["T3", 1800]]);
  assert.deepEqual(P.suggestAllocs(["T1"], 3000, trips, []).map(x => x.amount), [3000]);
  assert.deepEqual(P.suggestAllocs([], 3000, trips, []), []);
});
t("pin checks: same vehicle, positive amounts, total not above the payment, no trip paid more than it earned", () => {
  const ok = [{ tripId: "T1", amount: 5000 }, { tripId: "T2", amount: 2000 }];
  assert.equal(P.allocProblem(ok, 7000, "V1", trips, [], "P1"), "");
  assert.match(P.allocProblem(ok, 6000, "V1", trips, [], "P1"), /more than the payment/i);
  assert.match(P.allocProblem([{ tripId: "T4", amount: 100 }], 7000, "V1", trips, [], "P1"), /same vehicle/i);
  assert.match(P.allocProblem([{ tripId: "T1", amount: 0 }], 7000, "V1", trips, [], "P1"), /amount/i);
  assert.match(P.allocProblem([{ tripId: "T1", amount: 5300 }], 7000, "V1", trips, [], "P1"), /more than the trip/i);
  assert.match(P.allocProblem([{ tripId: "T1", amount: 300 }], 7000, "V1", trips, [{ paymentId: "OLD", tripId: "T1", amount: 5000 }], "P1"), /more than the trip/i);
  assert.equal(P.allocProblem([{ tripId: "T1", amount: 300 }], 7000, "V1", trips, [{ paymentId: "P1", tripId: "T1", amount: 5000 }], "P1"), "");   // its own old pins are replaced
  assert.match(P.allocProblem([{ tripId: "T1", amount: 100 }, { tripId: "T1", amount: 100 }], 7000, "V1", trips, [], "P1"), /twice/i);
  assert.match(P.allocProblem(ok, 7000, "", trips, [], "P1"), /vehicle/i);
  assert.equal(P.allocProblem([], 7000, "V1", trips, [], "P1"), "");
});

// ── company invoices ──
const inv = { companyId: "CO", invoiceNo: "INV-001", invoiceDate: "2026-12-28", amount: "20800", tripIds: ["T1", "T2"] };
t("invoice: number unique per company, amount above zero, trips of that company and not on another invoice", () => {
  assert.equal(P.invoiceProblem(inv, ctx({ trips })), "");
  assert.match(P.invoiceProblem({ ...inv, invoiceNo: " " }, ctx({ trips })), /invoice number/i);
  assert.match(P.invoiceProblem({ ...inv, amount: "0" }, ctx({ trips })), /amount/i);
  assert.match(P.invoiceProblem({ ...inv, companyId: "" }, ctx({ trips })), /company/i);
  assert.match(P.invoiceProblem({ ...inv, invoiceDate: "" }, ctx({ trips })), /date/i);
  assert.match(P.invoiceProblem(inv, ctx({ trips, invoices: [{ id: "I0", companyId: "CO", invoiceNo: "inv-001" }] })), /already/i);
  assert.equal(P.invoiceProblem(inv, ctx({ trips, id: "I0", invoices: [{ id: "I0", companyId: "CO", invoiceNo: "inv-001" }] })), "");
  assert.match(P.invoiceProblem({ ...inv, tripIds: ["T1", "T9"] }, ctx({ trips })), /trip/i);
  const taken = trips.map(x => x.id === "T2" ? { ...x, invoiceId: "I7" } : x);
  assert.match(P.invoiceProblem(inv, ctx({ trips: taken })), /already on invoice/i);
  assert.equal(P.invoiceProblem(inv, ctx({ trips: taken, id: "I7" })), "");                         // editing invoice I7 keeps its own trips
  assert.match(P.invoiceProblem({ ...inv, tripIds: ["T1"] }, ctx({ trips: trips.map(x => x.id === "T1" ? { ...x, companyId: "OTHER" } : x) })), /company/i);
});
t("invoice summary: trips' company amount against the invoice amount, difference shown not blocked", () => {
  const s = P.invoiceSummary({ amount: 20800 }, trips.filter(x => ["T1", "T2"].includes(x.id)));
  assert.deepEqual([s.tripsAmount, s.difference, s.tons], [20800, 0, 80]);
  assert.equal(P.invoiceSummary({ amount: 24000 }, [trips[0]]).difference, 24000 - 10400);
});
t("invoice plan: links the chosen trips, and frees the ones taken off when it is edited or deleted", () => {
  const rec = P.buildInvoice(inv, ctx({ trips }));
  assert.deepEqual([rec.id, rec.companyId, rec.invoiceNo, rec.amount, rec.tons, rec.contractId], ["P1", "CO", "INV-001", 20800, 80, "K1"]);
  const plan = P.invoiceLinkPlan("P1", ["T2", "T3"], trips.map(x => x.id === "T1" ? { ...x, invoiceId: "P1" } : x.id === "T2" ? { ...x, invoiceId: "P1" } : x));
  assert.deepEqual(plan.link.map(x => x.id).sort(), ["T3"]);       // T2 already linked
  assert.deepEqual(plan.unlink.map(x => x.id), ["T1"]);            // T1 taken off
  assert.deepEqual(P.invoiceLinkPlan("P1", [], trips.map(x => x.id === "T1" ? { ...x, invoiceId: "P1" } : x)).unlink.map(x => x.id), ["T1"]);
  assert.ok(P.invoiceLinkPlan("P1", ["T3"], trips).link.every(x => x.invoiceId === "P1"));
  assert.ok(P.invoiceLinkPlan("P1", [], trips.map(x => ({ ...x, invoiceId: "P1" }))).unlink.every(x => x.invoiceId === ""));
});

console.log(`\n${n} tests passed`);
