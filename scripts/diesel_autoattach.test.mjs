// Run: node scripts/diesel_autoattach.test.mjs
import assert from "node:assert/strict";
import { parseNowTs, isFreshConfirmed, pickTripForRequest, attachPatch, detachPatch } from "../src/diesel_autoattach.js";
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
t("skips a trip that already carries a payment: Shree paid (any field), net paid, paid DI line", () => {
  const bad = [
    trip({ id: "shr", shreeStatus: "paid" }), trip({ id: "part", shreeStatus: "partially_paid" }), trip({ id: "amt", paidAmount: 100 }),
    trip({ id: "net", netPaid: 500 }), trip({ id: "line", diLines: [{ diNo: "1", paid: true }] }), trip({ id: "lineamt", diLines: [{ diNo: "1", paidAmount: 10 }] }),
    trip({ id: "ps", paymentStatus: "Paid" }),
  ];
  assert.equal(pickTripForRequest(req(), bad, [], []), null);
  const fresh = trip({ id: "fresh", shreeStatus: "Pending Bill", paymentStatus: "Unpaid", paidAmount: 0, netPaid: 0, diLines: [{ diNo: "1", paid: false }] });
  assert.equal(pickTripForRequest(req(), [...bad, fresh], [], []).id, "fresh");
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
console.log(`\n${n} passed`);
