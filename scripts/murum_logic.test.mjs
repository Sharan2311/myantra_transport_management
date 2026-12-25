// Run: node scripts/murum_logic.test.mjs
import assert from "node:assert/strict";
import * as M from "../src/murum_logic.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

const V_A = { id: "VA", truckNo: "KA 28 AA 3851" };
const trip = (id, date, vehicleId, tons, extra = {}) => ({ id, entryDate: date, vehicleId, truckNo: "X", tons, ownerRate: 130, ownerAmount: tons * 130, companyId: "CO", companyRate: 297, companyAmount: tons * 297, sourceId: "S1", ts: 1, ...extra });
const diesel = (over = {}) => ({ id: "D1", indentNo: 501, truckNo: "KA28AA3851", material: "murum", status: "confirmed", confirmedAmount: 20000, cashAmount: 0, date: "2026-12-26", ts: 1, ...over });

// ── The owner's worked example ───────────────────────────────────────────────
t("worked example: A fills 20000, 3 trips x 40 t -> 120 t, transport 15600, vehicle owes M Yantra 4400", () => {
  const data = {
    trips: [trip("T1", "2026-12-26", "VA", 40), trip("T2", "2026-12-26", "VA", 40), trip("T3", "2026-12-26", "VA", 40)],
    dieselRequests: [diesel()],
  };
  const L = M.vehicleLedger(data, V_A);
  assert.equal(L.tons, 120);
  assert.equal(L.trips, 3);
  assert.equal(L.earned, 15600);
  assert.equal(L.diesel, 20000);
  assert.equal(L.balance, -4400);                       // negative = the vehicle owes M Yantra
  assert.deepEqual(L.rows.map(r => r.kind), ["Trip", "Trip", "Trip", "Diesel"]);
});

t("next day trips are set against the earlier shortfall (carried forward)", () => {
  const data = {
    trips: [trip("T1", "2026-12-26", "VA", 120), trip("T4", "2026-12-27", "VA", 40), trip("T5", "2026-12-27", "VA", 40)],
    dieselRequests: [diesel()],
  };
  const L = M.vehicleLedger(data, V_A);
  assert.equal(L.balance, 6000);                        // -4400 + 10400
  const day2 = M.vehicleLedger(data, V_A, { from: "2026-12-27" });
  assert.equal(day2.rows[0].detail, "Balance brought forward");
  assert.equal(day2.rows[0].amount, -4400);
  assert.equal(day2.balance, 6000);
});

t("the vehicle paying back M Yantra, and M Yantra paying the owner, both clear the balance", () => {
  const base = { trips: [trip("T1", "2026-12-26", "VA", 120)], dieselRequests: [diesel()] };
  const back = M.vehicleLedger({ ...base, payments: [{ id: "P1", kind: "owner_returned", vehicleId: "VA", amount: 4400, date: "2026-12-28" }] }, V_A);
  assert.equal(back.balance, 0); assert.equal(back.returned, 4400);
  const base2 = { trips: [trip("T1", "2026-12-26", "VA", 120), trip("T2", "2026-12-27", "VA", 80)], dieselRequests: [diesel()] };
  const paid = M.vehicleLedger({ ...base2, payments: [{ id: "P2", kind: "owner_paid", vehicleId: "VA", amount: 6000, date: "2026-12-28" }] }, V_A);
  assert.equal(paid.balance, 0); assert.equal(paid.paid, 6000);
});

// ── Which diesel counts ──────────────────────────────────────────────────────
t("only confirmed MURUM diesel with a real amount is charged", () => {
  const data = { trips: [trip("T1", "2026-12-26", "VA", 40)], dieselRequests: [
    diesel({ id: "c", material: "cement" }),                    // cement diesel: not ours
    diesel({ id: "u", material: undefined }),                   // old request, no material = cement
    diesel({ id: "o", status: "open" }),                        // not confirmed yet
    diesel({ id: "f", fullTank: true, confirmedAmount: null, status: "confirmed" }),   // full tank, amount pending
    diesel({ id: "w", truckNo: "MH12ZZ0001" }),                 // another vehicle
  ] };
  const L = M.vehicleLedger(data, V_A);
  assert.equal(L.diesel, 0);
  assert.equal(L.pendingFullTank, 1);
  assert.equal(L.balance, 5200);
  // once the real amount is entered it counts
  const after = M.vehicleLedger({ ...data, dieselRequests: [diesel({ id: "f", fullTank: true, confirmedAmount: 18000 })] }, V_A);
  assert.equal(after.diesel, 18000); assert.equal(after.pendingFullTank, 0);
});

t("two fills on one vehicle in one day both count; truck number spacing does not matter", () => {
  const data = { trips: [trip("T1", "2026-12-26", "VA", 40)], dieselRequests: [diesel({ id: "a", confirmedAmount: 8000 }), diesel({ id: "b", truckNo: "ka 28 aa 3851", confirmedAmount: 7000 })] };
  assert.equal(M.vehicleLedger(data, V_A).diesel, 15000);
});

t("cash given on a murum request IS deducted together with the diesel (owner decision)", () => {
  const L = M.vehicleLedger({ trips: [], dieselRequests: [diesel({ cashAmount: 500 })] }, V_A);
  assert.equal(L.rows[0].cash, 500); assert.equal(L.rows[0].diesel, 20000); assert.equal(L.rows[0].amount, -20500);
  assert.equal(L.diesel, 20500); assert.equal(L.balance, -20500);
});

t("a fill is charged on the day it was CONFIRMED, not the day it was requested", () => {
  assert.equal(M.dieselChargeDate({ confirmedAt: "27/12/26, 2:00 pm", date: "2026-12-26" }), "2026-12-27");
  assert.equal(M.dieselChargeDate({ confirmedAt: "9/1/2027, 10:05 am", date: "2026-12-26" }), "2027-01-09");
  assert.equal(M.dieselChargeDate({ confirmedAt: "", date: "2026-12-26" }), "2026-12-26");       // unreadable -> request date
  assert.equal(M.dieselChargeDate({ confirmedAt: "garbage", date: "2026-12-26T10:00" }), "2026-12-26");
  const data = { trips: [trip("T1", "2026-12-26", "VA", 40)], dieselRequests: [diesel({ date: "2026-12-26", confirmedAt: "27/12/26, 9:00 am" })] };
  const L = M.vehicleLedger(data, V_A);
  assert.equal(L.rows.find(r => r.kind === "Diesel").date, "2026-12-27");
  assert.equal(M.vehicleLedger(data, V_A, { to: "2026-12-26" }).diesel, 0);      // not yet charged on the 26th
});

// ── Trip amounts and rates ───────────────────────────────────────────────────
t("trip amounts: 120 t at 297 / 130 / 20 / 20, royalty 0 -> margin 127 per MT", () => {
  const a = M.computeTrip({ tons: 120, company: 297, owner: 130, material: 20, loading: 20, royalty: 0 });
  assert.deepEqual(a, { companyAmount: 35640, ownerAmount: 15600, materialAmount: 2400, loadingAmount: 2400, royaltyAmount: 0, cost: 20400, margin: 15240 });
  assert.equal(a.margin / 120, 127);
});
t("royalty per MT lowers the margin", () => {
  const a = M.computeTrip({ tons: 120, company: 297, owner: 130, material: 20, loading: 20, royalty: 10 });
  assert.equal(a.royaltyAmount, 1200); assert.equal(a.margin, 14040);
});

const rates = [
  { kind: "company", contractId: "K1", rate: 297, effectiveFrom: "2026-12-01", ts: 1 },
  { kind: "owner", contractId: "K1", rate: 130, effectiveFrom: "2026-12-01", ts: 1 },
  { kind: "material", sourceId: "S1", rate: 20, effectiveFrom: "2026-12-01", ts: 1 },
  { kind: "material", sourceId: "S2", rate: 25, effectiveFrom: "2026-12-01", ts: 1 },
  { kind: "loading", sourceId: "S1", rate: 20, effectiveFrom: "2026-12-01", ts: 1 },
  { kind: "owner", contractId: "K1", rate: 140, effectiveFrom: "2027-01-01", ts: 2 },
];
t("rates are picked by entry date and by source; a missing royalty is flagged", () => {
  const a = M.ratesForTrip(rates, { contractId: "K1", sourceId: "S1" }, "2026-12-26");
  assert.deepEqual([a.company, a.owner, a.material, a.loading, a.royalty], [297, 130, 20, 20, 0]);
  assert.deepEqual(a.missing, ["royalty"]);
  assert.equal(M.ratesForTrip(rates, { contractId: "K1", sourceId: "S2" }, "2026-12-26").material, 25);
  assert.equal(M.ratesForTrip(rates, { contractId: "K1", sourceId: "S1" }, "2027-01-05").owner, 140);
  assert.equal(M.ratesForTrip(rates, { contractId: "K1", sourceId: "S1" }, "2026-11-30").owner, 0);
});

// ── Payees (separate ledgers, payee changes by source) ──────────────────────
t("material and loading are separate ledgers; the payee follows the source", () => {
  const data = {
    trips: [
      trip("T1", "2026-12-26", "VA", 120, { materialPayeeId: "LAND1", materialRate: 20, materialAmount: 2400, loadingPayeeId: "LOAD1", loadingRate: 20, loadingAmount: 2400 }),
      trip("T2", "2026-12-27", "VB", 40, { sourceId: "S2", materialPayeeId: "LAND2", materialRate: 25, materialAmount: 1000, loadingPayeeId: "LOAD1", loadingRate: 20, loadingAmount: 800 }),
    ],
    payments: [{ id: "PP1", kind: "payee_paid", head: "material", payeeId: "LAND1", amount: 1000, date: "2026-12-28" }],
  };
  const land1 = M.payeeLedger(data, "material", "LAND1");
  assert.equal(land1.balance, 1400); assert.equal(land1.tons, 120);
  assert.equal(M.payeeLedger(data, "material", "LAND2").balance, 1000);
  const load1 = M.payeeLedger(data, "loading", "LOAD1");
  assert.equal(load1.balance, 3200); assert.equal(load1.tons, 160);      // loading payment above was for material: not mixed in
});

// ── Company receivable ───────────────────────────────────────────────────────
t("company: 120 t x 297 billed, 30000 received with a 500 deduction -> 5140 still to receive", () => {
  const data = { trips: [trip("T1", "2026-12-26", "VA", 120)], payments: [{ id: "R1", kind: "company_received", companyId: "CO", amount: 30000, deduction: 500, deductionReason: "Shortage", date: "2026-12-30" }] };
  const L = M.companyLedger(data, "CO");
  assert.equal(L.billed, 35640); assert.equal(L.received, 30000); assert.equal(L.deducted, 500);
  assert.equal(L.balance, 5140); assert.equal(L.tons, 120);
});

// ── Owner with several vehicles, per-trip view, progress ─────────────────────
t("owner total = sum of his vehicles, each vehicle keeps its own balance", () => {
  const VB = { id: "VB", truckNo: "MH12ZZ0001" };
  const data = { trips: [trip("T1", "2026-12-26", "VA", 120), trip("T2", "2026-12-26", "VB", 40)], dieselRequests: [diesel()] };
  const o = M.ownerSummary(data, { id: "OW" }, [V_A, VB]);
  assert.deepEqual(o.vehicles.map(x => x.balance), [-4400, 5200]);
  assert.equal(o.balance, 800); assert.equal(o.tons, 160);
});
t("paying the OWNER sets A's shortfall off against B's credit; a payment pinned to a vehicle stays on that vehicle", () => {
  const VB = { id: "VB", truckNo: "MH12ZZ0001" };
  const base = { trips: [trip("T1", "2026-12-26", "VA", 120), trip("T2", "2026-12-26", "VB", 40)], dieselRequests: [diesel()] };
  // owner is owed 800 in total (−4400 + 5200): paying him 800 settles everything
  const settled = M.ownerSummary({ ...base, payments: [{ id: "P1", kind: "owner_paid", ownerId: "OW", amount: 800, date: "2026-12-28" }] }, { id: "OW" }, [V_A, VB]);
  assert.equal(settled.balance, 0); assert.equal(settled.ownerPaid, 800);
  assert.deepEqual(settled.vehicles.map(x => x.balance), [-4400, 5200]);   // vehicle figures unchanged by an owner-level payment
  // a payment pinned to vehicle B is inside B's balance, and is not counted twice at owner level
  const pinned = M.ownerSummary({ ...base, payments: [{ id: "P2", kind: "owner_paid", ownerId: "OW", vehicleId: "VB", amount: 5200, date: "2026-12-28" }] }, { id: "OW" }, [V_A, VB]);
  assert.deepEqual(pinned.vehicles.map(x => x.balance), [-4400, 0]); assert.equal(pinned.balance, -4400); assert.equal(pinned.ownerPaid, 0);
  // the owner paying M Yantra back
  const back = M.ownerSummary({ ...base, payments: [{ id: "P3", kind: "owner_returned", ownerId: "OW", amount: 100, date: "2026-12-28" }] }, { id: "OW" }, [V_A, VB]);
  assert.equal(back.balance, 900);
  // an owner payment dated after the window end is not counted
  assert.equal(M.ownerSummary({ ...base, payments: [{ id: "P4", kind: "owner_paid", ownerId: "OW", amount: 800, date: "2026-12-30" }] }, { id: "OW" }, [V_A, VB], { to: "2026-12-29" }).balance, 800);
});
t("per-trip view: diesel from attached fills; payments pinned to a trip", () => {
  const trips = [trip("T1", "2026-12-26", "VA", 40), trip("T2", "2026-12-26", "VA", 40), trip("T3", "2026-12-26", "VA", 40)];
  const att = M.dieselAttachments([diesel()], trips, [{ requestId: "D1", tripId: "T1" }, { requestId: "D1", tripId: "T2" }, { requestId: "D1", tripId: "T3" }]);
  const v = M.tripView(trips, M.dieselByTrip(att), [{ paymentId: "P1", tripId: "T1", amount: 1000 }]);
  assert.equal(v.reduce((s, x) => s + x.dieselShare, 0), 20000);
  assert.equal(v[0].paid, 1000); assert.equal(v[0].earned, 5200);
  assert.equal(M.tripView([], {}).length, 0);
  assert.equal(M.tripView(trips, {})[0].dieselShare, 0);       // nothing attached -> no share shown
});

// ── One fill attached to several trips: split by tons, never above diesel + cash ──
t("attached fill is split by tons and the shares add up to exactly the confirmed amount", () => {
  const trips = [trip("T1", "2026-12-26", "VA", 40), trip("T2", "2026-12-26", "VA", 30), trip("T3", "2026-12-26", "VA", 33)];
  const links = trips.map(x => ({ requestId: "D1", tripId: x.id }));
  const [a] = M.dieselAttachments([diesel({ confirmedAmount: 20000 })], trips, links);
  assert.equal(a.cap, 20000);
  assert.equal(a.rows.length, 3);
  assert.equal(a.rows.reduce((s, r) => s + r.amount, 0), 20000);       // rounding remainder lands on the last row, never above the cap
  assert.equal(a.rows[0].amount, 7766.99);                             // 20000 x 40 / 103
  assert.equal(a.attachedTons, 103);
});
t("cap = diesel + cash, the same figure that is deducted from the vehicle", () => {
  const trips = [trip("T1", "2026-12-26", "VA", 40), trip("T2", "2026-12-26", "VA", 40)];
  const links = [{ requestId: "D1", tripId: "T1" }, { requestId: "D1", tripId: "T2" }];
  const [a] = M.dieselAttachments([diesel({ confirmedAmount: 20000, cashAmount: 500 })], trips, links);
  assert.equal(a.cap, 20500);
  assert.equal(a.rows.reduce((s, r) => s + r.amount, 0), 20500);
});
t("attaching is display only: the vehicle balance does not change", () => {
  const trips = [trip("T1", "2026-12-26", "VA", 120)];
  const base = { trips, dieselRequests: [diesel()] };
  const before = M.vehicleLedger(base, V_A).balance;
  M.dieselAttachments(base.dieselRequests, trips, [{ requestId: "D1", tripId: "T1" }]);
  assert.equal(M.vehicleLedger(base, V_A).balance, before);
  assert.equal(before, 15600 - 20000);
});
t("only a confirmed murum fill of the same vehicle can be attached, once per trip", () => {
  const T1 = trip("T1", "2026-12-26", "VA", 40);
  assert.equal(M.attachProblem(diesel(), T1, V_A, []), null);
  assert.match(M.attachProblem(diesel({ status: "open" }), T1, V_A, []), /confirmed/i);
  assert.match(M.attachProblem(diesel({ material: "cement" }), T1, V_A, []), /murum/i);
  assert.match(M.attachProblem(diesel({ material: null }), T1, V_A, []), /murum/i);
  assert.match(M.attachProblem(diesel({ truckNo: "KA 28 ZZ 1" }), T1, V_A, []), /same vehicle/i);
  assert.match(M.attachProblem(diesel(), T1, V_A, [{ requestId: "D1", tripId: "T1" }]), /already/i);
  assert.match(M.attachProblem(diesel({ confirmedAmount: 0 }), T1, V_A, []), /confirmed/i);
  assert.match(M.attachProblem(diesel({ fullTank: true, confirmedAmount: 0 }), T1, V_A, []), /confirmed/i);   // full tank still waiting for its amount
});
t("a fill with nothing attached shows no trips; links to unknown trips or ineligible fills are ignored", () => {
  const trips = [trip("T1", "2026-12-26", "VA", 40)];
  const [a] = M.dieselAttachments([diesel()], trips, []);
  assert.deepEqual(a.rows, []); assert.equal(a.cap, 20000); assert.equal(a.unattached, 20000);
  const x = M.dieselAttachments([diesel({ status: "open" })], trips, [{ requestId: "D1", tripId: "T1" }]);
  assert.equal(x.length, 0);
  const y = M.dieselAttachments([diesel()], trips, [{ requestId: "D1", tripId: "NOPE" }]);
  assert.deepEqual(y[0].rows, []);
});
// ── A vehicle changes owner: each owner keeps his own period (owner decision, 25 Dec 2026) ──
const VX = { id: "VX", truckNo: "KA 28 XX 1", ownerId: "O2" };
const hist = [{ id: "H1", vehicleId: "VX", ownerId: "O1", fromDate: "", toDate: "2026-12-27" }, { id: "H2", vehicleId: "VX", ownerId: "O2", fromDate: "2026-12-28", toDate: "" }];
const changed = {
  vehicleOwners: hist,
  trips: [trip("X1", "2026-12-26", "VX", 40, { ownerId: "O1" }), trip("X2", "2026-12-29", "VX", 30, { ownerId: "O2" })],
  dieselRequests: [diesel({ id: "DX1", truckNo: "KA28XX1", confirmedAmount: 3000, confirmedAt: "27/12/26, 10:00 am", date: "2026-12-27" }),
                   diesel({ id: "DX2", truckNo: "KA28XX1", confirmedAmount: 1000, confirmedAt: "29/12/26, 10:00 am", date: "2026-12-29" })],
  payments: [{ id: "PX1", kind: "owner_paid", ownerId: "O1", vehicleId: "VX", amount: 1000, date: "2026-12-30" }],
};
t("owner change: each owner keeps the trips, diesel and payments of his own period", () => {
  const o1 = M.ownerSummary(changed, { id: "O1" }, [VX]);
  const o2 = M.ownerSummary(changed, { id: "O2" }, [VX]);
  assert.equal(o1.tons, 40);  assert.equal(o1.balance, 40 * 130 - 3000 - 1000);          // 5200 earned, 3000 diesel, 1000 paid (even though paid after the change)
  assert.equal(o2.tons, 30);  assert.equal(o2.balance, 30 * 130 - 1000);                 // starts from zero on 28 Dec
  assert.equal(o1.vehicles.length, 1); assert.equal(o2.vehicles.length, 1);
});
t("owner change: the vehicle's own ledger still shows both periods together", () => {
  const v = M.vehicleLedger(changed, VX);
  assert.equal(v.tons, 70);
});
t("owner change: an owner who never had the vehicle sees nothing of it", () => {
  const o3 = M.ownerSummary(changed, { id: "O3" }, [VX]);
  assert.equal(o3.vehicles.length, 0); assert.equal(o3.balance, 0);
});
t("owner change: with no owner history the whole vehicle belongs to the owner asked about (earlier behaviour)", () => {
  const plain = { trips: [trip("Y1", "2026-12-26", "VA", 10)], dieselRequests: [], payments: [] };
  assert.equal(M.ownerSummary(plain, { id: "OW" }, [V_A]).balance, 1300);
});

t("progress against 25000 MT", () => {
  const p = M.progress([trip("T1", "d", "VA", 120), trip("T2", "d", "VA", 80)], 25000);
  assert.deepEqual(p, { done: 200, remaining: 24800, percent: 0.8 });
  assert.deepEqual(M.progress([], 0), { done: 0, remaining: 0, percent: 0 });
});

console.log(`\n${n} tests passed`);
