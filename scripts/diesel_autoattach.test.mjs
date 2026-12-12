// Run: node scripts/diesel_autoattach.test.mjs
import assert from "node:assert/strict";
import { parseNowTs, isFreshConfirmed, pickTripForRequest, attachPatch, detachPatch, eligibleTrips, offerableTrips, netAfterDiesel, walletEmpIdOf, decideAttach } from "../src/diesel_autoattach.js";
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok -", name); };
const NOW = new Date(2026, 11, 9, 15, 30).getTime();                       // 9 Dec 2026, 3:30 pm local
const req = (o = {}) => ({ id: "R1", indentNo: 501, truckNo: "TS05UA6239", status: "confirmed", loanAdded: false, tripId: "", lrNo: "", amount: 5000, confirmedAt: "09/12/26, 2:00 pm", ...o });
const trip = (o = {}) => ({ id: "T1", type: "outbound", truckNo: "TS 05 UA 6239", lrNo: "SGNC317", date: "2026-12-08", createdAt: "08/12/26, 1:00 pm", dieselIndentNo: "", dieselIndentNo2: "", dieselEstimate: 0, dieselEstimate2: 0, driverSettled: false, ...o });

t("nowTs format parses: d/m/yy, h:mm am/pm (day first)", () => {
  assert.equal(parseNowTs("09/12/26, 2:00 pm"), new Date(2026, 11, 9, 14, 0).getTime());
  assert.equal(parseNowTs("9/12/26, 12:05 am"), new Date(2026, 11, 9, 0, 5).getTime());
  assert.equal(parseNowTs("09/12/26, 12:30 PM"), new Date(2026, 11, 9, 12, 30).getTime());
  assert.equal(parseNowTs(""), null); assert.equal(parseNowTs("junk"), null); assert.equal(parseNowTs(null), null);
});
t("fresh confirmed request: confirmed, unattached, not loan-added, not opted out, within 24h", () => {
  assert.equal(isFreshConfirmed(req(), NOW), true);
  assert.equal(isFreshConfirmed(req({ status: "open" }), NOW), false);
  assert.equal(isFreshConfirmed(req({ status: "attached" }), NOW), false);
  assert.equal(isFreshConfirmed(req({ loanAdded: true }), NOW), false);
  assert.equal(isFreshConfirmed(req({ tripId: "X" }), NOW), false);
  assert.equal(isFreshConfirmed(req({ lrNo: "SGNC1" }), NOW), false);
  assert.equal(isFreshConfirmed(req({ noAutoAttach: true }), NOW), false);
  assert.equal(isFreshConfirmed(req({ confirmedAt: "07/12/26, 2:00 pm" }), NOW), false);   // 2 days old
  assert.equal(isFreshConfirmed(req({ confirmedAt: "" }), NOW), false);                   // no time: never guess
  assert.equal(isFreshConfirmed(req({ confirmedAt: "09/12/26, 3:00 pm" }), NOW - 3600e3 * 40), false); // confirmed in the future
});
t("picks the most recent eligible trip of the same vehicle (spaces / case ignored)", () => {
  const trips = [trip({ id: "A", date: "2026-12-05", lrNo: "L1" }), trip({ id: "B", date: "2026-12-08", lrNo: "L2" }), trip({ id: "C", date: "2026-12-06", lrNo: "L3" })];
  assert.equal(pickTripForRequest(req({ truckNo: "ts05ua6239" }), trips, []).id, "B");
});
t("same date: the later-created trip wins", () => {
  const trips = [trip({ id: "A", createdAt: "08/12/26, 1:00 pm" }), trip({ id: "B", createdAt: "08/12/26, 4:00 pm" })];
  assert.equal(pickTripForRequest(req(), trips, []).id, "B");
});
t("skips: other vehicle, other trip types, diesel already attached (either slot or estimate), any driver payment, driver settled", () => {
  const ok = trip({ id: "OK", date: "2026-12-01" });
  const trips = [
    trip({ id: "other", truckNo: "KA01AB1234", date: "2026-12-08" }),
    trip({ id: "inb", type: "inbound", date: "2026-12-08" }),
    trip({ id: "has1", dieselIndentNo: "490", date: "2026-12-08" }),
    trip({ id: "has2", dieselIndentNo2: "491", date: "2026-12-08" }),
    trip({ id: "est", dieselEstimate: 1200, date: "2026-12-08" }),
    trip({ id: "paid", date: "2026-12-08" }),
    trip({ id: "settled", driverSettled: true, date: "2026-12-08" }),
    ok,
  ];
  const pays = [{ tripId: "paid", amount: 1 }];
  assert.equal(pickTripForRequest(req(), trips, pays).id, "OK");
  assert.equal(pickTripForRequest(req(), trips.filter(x => x.id !== "OK"), pays), null);
});
t("skips a trip with a payment request marked done (even a small one) — real case SKLC3384", () => {
  const trips = [trip({ id: "old", date: "2026-10-14" }), trip({ id: "ok", date: "2026-10-01" })];
  const reqs = [{ tripId: "old", status: "done", amount: 26 }];
  assert.equal(pickTripForRequest(req(), trips, [], reqs).id, "ok");
  assert.equal(pickTripForRequest(req(), [trips[0]], [], reqs), null);
  assert.equal(pickTripForRequest(req(), [trips[0]], [], [{ tripId: "old", status: "pending", amount: 5000 }]).id, "old");   // a pending request is not a payment yet
});
t("Shree payments are ignored; driver net paid still blocks", () => {
  const shree = [trip({ id: "shr", shreeStatus: "paid" }), trip({ id: "part", shreeStatus: "partially_paid" }), trip({ id: "amt", paidAmount: 100 }),
    trip({ id: "line", diLines: [{ diNo: "1", paid: true, paidAmount: 10 }] })];
  assert.equal(pickTripForRequest(req(), shree, [], []).id.length > 0, true);                       // all four are eligible
  assert.equal(pickTripForRequest(req(), [trip({ id: "net", netPaid: 500 })], [], []), null);
  assert.equal(pickTripForRequest(req(), [trip({ id: "net0", netPaid: 0, shreeStatus: "paid" })], [], []).id, "net0");
});
t("a trip flagged No Diesel is still eligible (owner decision)", () => {
  assert.equal(pickTripForRequest(req(), [trip({ noDieselConfirmed: true })], []).id, "T1");
});
t("no trip at all -> null", () => { assert.equal(pickTripForRequest(req(), [], []), null); });
t("attach patch: request attached with trip id + LR; trip gets amount (diesel+cash), indent no, lock", () => {
  const { updReq, updTrip } = attachPatch(req({ amount: 5000, confirmedAmount: 4000 }), trip());
  assert.equal(updReq.status, "attached"); assert.equal(updReq.tripId, "T1"); assert.equal(updReq.lrNo, "SGNC317");
  assert.equal(updTrip.dieselEstimate, 5000); assert.equal(updTrip.dieselIndentNo, "501"); assert.equal(updTrip.dieselIndentLocked, true);
  assert.equal(updTrip.dieselEstimate2, 0);
});
t("detach patch (slot 1): request back to confirmed, never auto-attach again; trip diesel cleared and unlocked", () => {
  const a = attachPatch(req(), trip());
  const { updReq, updTrip } = detachPatch(a.updReq, a.updTrip);
  assert.equal(updReq.status, "confirmed"); assert.equal(updReq.tripId, ""); assert.equal(updReq.lrNo, ""); assert.equal(updReq.noAutoAttach, true);
  assert.equal(updTrip.dieselIndentNo, ""); assert.equal(updTrip.dieselEstimate, 0); assert.equal(updTrip.dieselIndentLocked, false);
});
t("detach slot 1 keeps the 2nd indent's own amount; detach slot 2 keeps slot 1's", () => {
  const tr2 = trip({ dieselIndentNo: "501", dieselEstimate: 7000, dieselIndentNo2: "502", dieselEstimate2: 2000, dieselIndentLocked: true });
  const d1 = detachPatch(req({ indentNo: 501, status: "attached", tripId: "T1" }), tr2).updTrip;
  assert.equal(d1.dieselIndentNo, ""); assert.equal(d1.dieselEstimate, 2000); assert.equal(d1.dieselIndentLocked, true);
  const d2 = detachPatch(req({ indentNo: 502, status: "attached", tripId: "T1" }), tr2).updTrip;
  assert.equal(d2.dieselIndentNo2, ""); assert.equal(d2.dieselEstimate2, 0); assert.equal(d2.dieselEstimate, 5000); assert.equal(d2.dieselIndentLocked, true);
});
t("detach of a request that is not on this trip changes nothing and says so", () => {
  const r = detachPatch(req({ indentNo: 999, status: "attached", tripId: "T1" }), trip({ dieselIndentNo: "501", dieselEstimate: 5000 }));
  assert.equal(r.ok, false);
});

// ── eligibility, decision, wallet debit ─────────────────────────────────────────────────────────────────────────
const rich = (o = {}) => trip({ qty: 40, givenRate: 600, tafal: 300, advance: 0, shortageRecovery: 0, loanRecovery: 0, assignedEmpId: "E1", ...o });
t("eligibleTrips: no date window — a trip from months ago is listed, newest first", () => {
  const trips = [trip({ id: "old", date: "2026-01-05" }), trip({ id: "new", date: "2026-12-08" }), trip({ id: "mid", date: "2026-10-01" })];
  assert.deepEqual(eligibleTrips(req(), trips, [], []).map(x => x.id), ["new", "mid", "old"]);
});
t("eligibleTrips keeps every driver-payment / diesel rule", () => {
  const trips = [trip({ id: "diesel", dieselEstimate: 100 }), trip({ id: "pay" }), trip({ id: "set", driverSettled: true }), trip({ id: "net", netPaid: 1 }),
    trip({ id: "pr" }), trip({ id: "ok" }), trip({ id: "nodiesel", noDieselConfirmed: true })];
  const out = eligibleTrips(req(), trips, [{ tripId: "pay", amount: 10 }], [{ tripId: "pr", status: "done", amount: 26 }]).map(x => x.id).sort();
  assert.deepEqual(out, ["nodiesel", "ok"]);
});
t("netAfterDiesel: qty x rate - tafal - advance - diesel - recoveries (the same formula the trip save uses)", () => {
  assert.equal(netAfterDiesel(rich({ advance: 1000, shortageRecovery: 200, loanRecovery: 300 }), 5000), 24000 - 300 - 1000 - 5000 - 200 - 300);
  assert.equal(netAfterDiesel(rich(), 30000), -6300);
});
t("walletEmpIdOf: cash employee first, else assigned employee, '__none__' counts as none", () => {
  assert.equal(walletEmpIdOf({ cashEmpId: "C1", assignedEmpId: "E1" }), "C1");
  assert.equal(walletEmpIdOf({ cashEmpId: "__none__", assignedEmpId: "E1" }), "E1");
  assert.equal(walletEmpIdOf({}), "");
});
t("decide: exactly one eligible trip -> attach it", () => {
  const d = decideAttach(req(), { trips: [rich({ id: "A" })], driverPays: [], paymentRequests: [] });
  assert.equal(d.action, "attach"); assert.equal(d.trip.id, "A");
});
t("decide: two or more eligible trips -> choose (never guess), with the candidates", () => {
  const d = decideAttach(req(), { trips: [rich({ id: "A" }), rich({ id: "B", date: "2026-12-01" })], driverPays: [], paymentRequests: [] });
  assert.equal(d.action, "choose"); assert.deepEqual(d.candidates.map(x => x.id), ["A", "B"]);
});
t("decide: no eligible trip -> none (request stays confirmed, shows in Not Attached)", () => {
  assert.equal(decideAttach(req(), { trips: [], driverPays: [], paymentRequests: [] }).action, "none");
});
t("decide: a chosen trip is attached when still eligible; otherwise back to choose", () => {
  const ctx = { trips: [rich({ id: "A" }), rich({ id: "B" })], driverPays: [], paymentRequests: [] };
  const ok = decideAttach(req({ chosenTripId: "B" }), ctx);
  assert.equal(ok.action, "attach"); assert.equal(ok.trip.id, "B");
  const gone = decideAttach(req({ chosenTripId: "B" }), { ...ctx, driverPays: [{ tripId: "B", amount: 500 }] });
  assert.equal(gone.action, "choose"); assert.deepEqual(gone.candidates.map(x => x.id), ["A"]);
});
t("decide: skip requests that are not plain confirmed-and-unattached (attached, loan-added, opted out)", () => {
  const ctx = { trips: [rich()], driverPays: [], paymentRequests: [] };
  for (const o of [{ status: "attached" }, { loanAdded: true }, { noAutoAttach: true }, { lrNo: "X" }, { tripId: "T9" }, { status: "open" }])
    assert.equal(decideAttach(req(o), ctx).action, "skip", JSON.stringify(o));
});
t("decide: diesel that would make net negative needs an employee to debit; without one the trip is not offered", () => {
  const big = req({ amount: 30000 });
  const noEmp = rich({ id: "N", assignedEmpId: "" });
  const withEmp = rich({ id: "W" });
  assert.equal(decideAttach(big, { trips: [noEmp], driverPays: [], paymentRequests: [] }).action, "choose");     // blocked, owner decides
  assert.equal(decideAttach(big, { trips: [noEmp], driverPays: [], paymentRequests: [] }).candidates.length, 0);
  assert.equal(decideAttach(big, { trips: [withEmp], driverPays: [], paymentRequests: [] }).action, "attach");
  assert.equal(decideAttach(req({ amount: 1000 }), { trips: [noEmp], driverPays: [], paymentRequests: [] }).action, "attach");  // positive net: no employee needed
});
t("offerableTrips ignores the request's own state (used by Not Attached) but still hides trips nobody could be debited on", () => {
  const ctx = { trips: [rich({ id: "N", assignedEmpId: "" }), rich({ id: "W" })], driverPays: [], paymentRequests: [] };
  const o = offerableTrips(req({ noAutoAttach: true, amount: 30000 }), ctx);
  assert.deepEqual(o.candidates.map(x => x.id), ["W"]); assert.deepEqual(o.blocked.map(x => x.id), ["N"]);
});
t("attach patch: negative net writes the excess-diesel wallet debit exactly like the trip save", () => {
  const { xd, updTrip } = attachPatch(req({ amount: 30000 }), rich({ id: "TX", lrNo: "SKLC9" }), { by: "owner", createdAt: "12/12/26, 6:00 pm" });
  assert.equal(xd.id, "XD-TX"); assert.equal(xd.empId, "E1"); assert.equal(xd.amount, 6300); assert.equal(xd.type, "excess_diesel");
  assert.equal(xd.ref, "SKLC9"); assert.equal(xd.lrNo, "SKLC9"); assert.equal(xd.tripId, "TX"); assert.equal(xd.createdBy, "owner");
  assert.equal(updTrip.dieselEstimate, 30000);
  assert.equal(attachPatch(req({ amount: 1000 }), rich()).xd, null);
});
console.log(`\n${n} passed`);
