// Run: node scripts/murum_trips.test.mjs
import assert from "node:assert/strict";
import * as T from "../src/murum_trips.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

const contracts = [{ id: "K1", companyId: "CO", name: "Murum 25000", totalTons: 25000, active: true }];
const sources = [{ id: "S1", name: "Quarry A", materialPayeeId: "PM", loadingPayeeId: "PL", royaltyPayeeId: "PR", active: true },
                 { id: "S2", name: "Quarry B", materialPayeeId: "PM2", loadingPayeeId: "", royaltyPayeeId: "", active: true }];
const vehicles = [{ id: "V1", truckNo: "KA28AA3851", ownerId: "O2" }];
const vehicleOwners = [{ id: "H1", vehicleId: "V1", ownerId: "O1", fromDate: "", toDate: "2026-12-27" }, { id: "H2", vehicleId: "V1", ownerId: "O2", fromDate: "2026-12-28", toDate: "" }];
const R = (kind, rate, from, scope = {}) => ({ id: `${kind}${from}`, kind, rate, effectiveFrom: from, contractId: scope.c || "", sourceId: scope.s || "", ts: 1 });
const rates = [R("company", 297, "2026-12-25", { c: "K1" }), R("owner", 130, "2026-12-25", { c: "K1" }),
  R("material", 20, "2026-12-25", { s: "S1" }), R("loading", 20, "2026-12-25", { s: "S1" }), R("royalty", 10, "2026-12-25", { s: "S1" })];
const ctx = (over = {}) => ({ contracts, sources, vehicles, vehicleOwners, rates, trips: [], today: "2026-12-30", id: "T1", meta: { enteredBy: "Sharan", enteredAt: "now", ts: 5 }, ...over });
const input = (over = {}) => ({ entryDate: "2026-12-26", contractId: "K1", sourceId: "S1", vehicleId: "V1", tons: "40", slipNo: "W-1", note: "", ...over });

t("a good trip freezes every rate, amount and payee on the row", () => {
  const r = T.buildTrip(input(), ctx());
  assert.equal(r.error, undefined);
  const x = r.trip;
  assert.equal(x.companyRate, 297); assert.equal(x.ownerRate, 130); assert.equal(x.materialRate, 20); assert.equal(x.loadingRate, 20); assert.equal(x.royaltyRate, 10);
  assert.equal(x.companyAmount, 11880); assert.equal(x.ownerAmount, 5200); assert.equal(x.materialAmount, 800); assert.equal(x.loadingAmount, 800); assert.equal(x.royaltyAmount, 400);
  assert.equal(x.materialPayeeId, "PM"); assert.equal(x.loadingPayeeId, "PL"); assert.equal(x.royaltyPayeeId, "PR");
  assert.equal(x.companyId, "CO"); assert.equal(x.truckNo, "KA28AA3851"); assert.equal(x.ratesMissing, "");
  assert.equal(x.tons, 40); assert.equal(x.slipNo, "W-1"); assert.equal(x.enteredBy, "Sharan");
});
t("the owner is the owner on the trip date, not today's owner", () => {
  assert.equal(T.buildTrip(input({ entryDate: "2026-12-26" }), ctx()).trip.ownerId, "O1");
  assert.equal(T.buildTrip(input({ entryDate: "2026-12-28", slipNo: "" }), ctx()).trip.ownerId, "O2");
  assert.equal(T.ownerAt(vehicles[0], vehicleOwners, "2026-12-27"), "O1");
  assert.equal(T.ownerAt(vehicles[0], [], "2026-12-27"), "O2");           // no history -> current owner
});
t("the rate in force on the TRIP date is used (a later rate does not touch an earlier trip)", () => {
  const more = [...rates, R("owner", 140, "2026-12-29", { c: "K1" })];
  assert.equal(T.buildTrip(input({ entryDate: "2026-12-28", slipNo: "" }), ctx({ rates: more })).trip.ownerRate, 130);
  assert.equal(T.buildTrip(input({ entryDate: "2026-12-29", slipNo: "" }), ctx({ rates: more })).trip.ownerRate, 140);
});
t("royalty not decided: the trip saves with royalty 0 and is flagged, nothing else changes", () => {
  const noRoyalty = rates.filter(r => r.kind !== "royalty");
  const x = T.buildTrip(input(), ctx({ rates: noRoyalty })).trip;
  assert.equal(x.ratesMissing, "royalty"); assert.equal(x.royaltyRate, 0); assert.equal(x.royaltyAmount, 0); assert.equal(x.ownerAmount, 5200);
});
t("any missing rate is flagged, several are listed", () => {
  const x = T.buildTrip(input(), ctx({ rates: rates.filter(r => !["owner", "loading"].includes(r.kind)) })).trip;
  assert.equal(x.ratesMissing, "owner,loading");
});
t("a priced head with no payee on the source is refused with the source and head named", () => {
  const r = T.buildTrip(input({ sourceId: "S2" }), ctx({ rates: [...rates, R("material", 20, "2026-12-25", { s: "S2" }), R("loading", 20, "2026-12-25", { s: "S2" })] }));
  assert.match(r.error, /Quarry B/); assert.match(r.error, /loading/i);
});
t("an unpriced head with no payee is fine (flagged instead)", () => {
  const r = T.buildTrip(input({ sourceId: "S2" }), ctx());      // S2 has no rates at all
  assert.equal(r.error, undefined);
  assert.equal(r.trip.ratesMissing, "material,loading,royalty");
});
t("checks: tons, date, contract, source, vehicle", () => {
  assert.match(T.buildTrip(input({ tons: "0" }), ctx()).error, /tons/i);
  assert.match(T.buildTrip(input({ tons: "abc" }), ctx()).error, /tons/i);
  assert.match(T.buildTrip(input({ entryDate: "" }), ctx()).error, /date/i);
  assert.match(T.buildTrip(input({ entryDate: "2027-02-01" }), ctx()).error, /future/i);
  assert.match(T.buildTrip(input({ contractId: "" }), ctx()).error, /contract/i);
  assert.match(T.buildTrip(input({ sourceId: "" }), ctx()).error, /source/i);
  assert.match(T.buildTrip(input({ vehicleId: "" }), ctx()).error, /vehicle/i);
  assert.match(T.buildTrip(input({ contractId: "K9" }), ctx()).error, /contract/i);
});
t("a very heavy load is allowed but warned about", () => {
  const r = T.buildTrip(input({ tons: "75" }), ctx());
  assert.equal(r.error, undefined); assert.ok(r.warnings.some(w => /tons/i.test(w)));
  assert.equal(T.buildTrip(input({ tons: "40" }), ctx()).warnings.length, 0);
});
t("the same weighbridge slip twice on one contract is refused", () => {
  const first = T.buildTrip(input(), ctx()).trip;
  assert.match(T.buildTrip(input({ entryDate: "2026-12-27" }), ctx({ trips: [first], id: "T2" })).error, /slip/i);
  assert.equal(T.buildTrip(input({ slipNo: "W-2" }), ctx({ trips: [first], id: "T2" })).error, undefined);
  assert.equal(T.buildTrip(input({ slipNo: "" }), ctx({ trips: [{ ...first, slipNo: "" }], id: "T2" })).error, undefined);     // no slip number: nothing to compare
  assert.equal(T.buildTrip(input(), ctx({ trips: [first], id: "T1" })).error, undefined);                                 // editing itself is not a duplicate
});
t("tons correction recalculates with the trip's OWN saved rates, not today's", () => {
  const x = T.buildTrip(input(), ctx()).trip;
  const y = T.retons(x, "42.5");
  assert.equal(y.tons, 42.5); assert.equal(y.ownerAmount, 5525); assert.equal(y.companyAmount, 12622.5); assert.equal(y.materialAmount, 850); assert.equal(y.royaltyAmount, 425);
  assert.equal(y.ownerRate, 130); assert.equal(y.materialPayeeId, "PM");
  assert.equal(T.retons(x, "0"), null); assert.equal(T.retons(x, "x"), null);
});
t("re-price: flagged trips get only the rates that are now set, for their own date and source; others untouched", () => {
  const noRoyalty = rates.filter(r => r.kind !== "royalty");
  const a = T.buildTrip(input({ entryDate: "2026-12-26", slipNo: "A" }), ctx({ rates: noRoyalty, id: "A" })).trip;
  const b = T.buildTrip(input({ entryDate: "2026-12-28", slipNo: "B" }), ctx({ rates: noRoyalty, id: "B" })).trip;
  const ok = T.buildTrip(input({ entryDate: "2026-12-27", slipNo: "C" }), ctx({ id: "C" })).trip;       // fully priced
  const later = [...noRoyalty, R("royalty", 12, "2026-12-27", { s: "S1" })];                              // royalty starts 27 Dec
  const out = T.repriceTrips([a, b, ok], later, sources);
  assert.deepEqual(out.updated.map(x => x.id), ["B"]);                                                    // A is before 27 Dec: still no royalty for its date
  assert.equal(out.updated[0].royaltyRate, 12); assert.equal(out.updated[0].royaltyAmount, 480); assert.equal(out.updated[0].ratesMissing, "");
  assert.equal(out.updated[0].ownerAmount, 5200);
  assert.deepEqual(out.stillMissing.map(x => x.id), ["A"]);
});
t("re-price: a rate that became available but whose payee is still unset is not applied", () => {
  const x = T.buildTrip(input({ sourceId: "S2" }), ctx()).trip;            // all three heads flagged, S2 has only a material payee
  const withRates = [...rates, R("material", 20, "2026-12-25", { s: "S2" }), R("loading", 20, "2026-12-25", { s: "S2" })];
  const out = T.repriceTrips([x], withRates, sources);
  assert.equal(out.updated[0].materialRate, 20); assert.equal(out.updated[0].materialPayeeId, "PM2");
  assert.equal(out.updated[0].loadingRate, 0);                              // loading payee of S2 still unset -> stays flagged
  assert.equal(out.updated[0].ratesMissing, "loading,royalty");
});
t("delete: refused while a payment, diesel fill or invoice is attached", () => {
  const x = T.buildTrip(input(), ctx()).trip;
  assert.equal(T.deleteProblem(x, {}), "");
  assert.match(T.deleteProblem(x, { allocs: [{ tripId: "T1" }] }), /payment/i);
  assert.match(T.deleteProblem(x, { links: [{ tripId: "T1" }] }), /diesel/i);
  assert.match(T.deleteProblem({ ...x, invoiceId: "I1" }, {}), /invoice/i);
  assert.equal(T.deleteProblem(x, { allocs: [{ tripId: "OTHER" }] }), "");
});

console.log(`\n${n} tests passed`);
