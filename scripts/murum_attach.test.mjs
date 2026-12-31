// Run: node scripts/murum_attach.test.mjs — attaching a murum diesel fill to trips (display only, split by tons).
import assert from "node:assert/strict";
import { fillRows, buildLinks, unlinkRows } from "../src/murum_attach.js";
let k = 0; const t = (n, f) => { f(); k++; console.log("ok -", n); };

const fill = (o = {}) => ({ id: "f1", indentNo: 7, truckNo: "KA32B1234", status: "confirmed", material: "murum", confirmedAmount: 20000, cashAmount: 0, confirmedAt: "26/12/26, 9:00 am", date: "2026-12-26", ...o });
const trip = (id, tons, o = {}) => ({ id, truckNo: "KA32B1234", vehicleId: "v1", tons, entryDate: "2026-12-26", ...o });
const trips = [trip("a", 40), trip("b", 40), trip("c", 40), trip("z", 40, { truckNo: "KA01ZZ0001", vehicleId: "v2" })];

t("a confirmed murum fill lists the same-vehicle trips it could still be attached to", () => {
  const r = fillRows([fill()], trips, []);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].candidates.map(x => x.id).sort(), ["a", "b", "c"]);
  assert.equal(r[0].cap, 20000); assert.equal(r[0].unattached, 20000); assert.equal(r[0].rows.length, 0);
});
t("shares split by tons and always add up to the fill (cap = diesel + cash)", () => {
  const r = fillRows([fill({ cashAmount: 100 })], trips, [{ requestId: "f1", tripId: "a" }, { requestId: "f1", tripId: "b" }, { requestId: "f1", tripId: "c" }])[0];
  assert.equal(r.cap, 20100);
  assert.equal(r.rows.reduce((s, x) => s + x.amount, 0).toFixed(2), "20100.00");
  assert.equal(r.unattached, 0);
  assert.deepEqual(r.candidates, []);          // all three already attached
});
t("an open, unconfirmed, full-tank-pending or cement request is not listed", () => {
  const list = [fill({ status: "open" }), fill({ id: "g", fullTank: true, confirmedAmount: null }), fill({ id: "h", material: "" })];
  assert.equal(fillRows(list, trips, []).length, 0);
});
t("buildLinks makes one row per trip, refuses another vehicle, a duplicate, or nothing chosen", () => {
  const meta = { by: "Sharan", ts: 5, newId: (i => () => "id" + (++i))(0) };
  const ok = buildLinks(fill(), ["a", "b"], trips, [], meta);
  assert.equal(ok.error, ""); assert.deepEqual(ok.links.map(l => [l.requestId, l.tripId, l.createdBy, l.ts]), [["f1", "a", "Sharan", 5], ["f1", "b", "Sharan", 5]]);
  assert.match(buildLinks(fill(), ["z"], trips, [], meta).error, /same vehicle/);
  assert.match(buildLinks(fill(), ["a"], trips, [{ requestId: "f1", tripId: "a" }], meta).error, /already attached/);
  assert.match(buildLinks(fill(), [], trips, [], meta).error, /Choose at least one trip/);
  assert.match(buildLinks(fill({ status: "open" }), ["a"], trips, [], meta).error, /confirmed/);
});
t("a trip deleted or not found cannot be linked", () => {
  assert.match(buildLinks(fill(), ["nope"], trips, [], { by: "x", ts: 1, newId: () => "i" }).error, /trip/i);
});
t("unlinkRows returns the link ids of one fill, or of one trip", () => {
  const links = [{ id: "1", requestId: "f1", tripId: "a" }, { id: "2", requestId: "f1", tripId: "b" }, { id: "3", requestId: "f2", tripId: "a" }];
  assert.deepEqual(unlinkRows(links, { requestId: "f1", tripId: "a" }).map(l => l.id), ["1"]);
  assert.deepEqual(unlinkRows(links, { requestId: "f1" }).map(l => l.id), ["1", "2"]);
});
console.log(`${k} passed`);
