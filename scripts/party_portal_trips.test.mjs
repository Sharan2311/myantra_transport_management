// Run: node scripts/party_portal_trips.test.mjs — Party Portal shows every party trip, whatever its date, to every role.
import assert from "node:assert/strict";
import { visiblePartyTrips } from "../src/party_trips.js";
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok -", name); };
const day = (d) => { const x = new Date(Date.now() - d * 86400000); return x.toISOString().slice(0, 10); };
const T = (id, o = {}) => ({ id, orderType: "party", date: day(5), client: "Shree Cement Kodla", ...o });
const trips = [T("today", { date: day(0) }), T("yday", { date: day(1) }), T("two", { date: day(2) }), T("old", { date: day(30) }), T("godown", { orderType: "godown" })];
t("shows party trips from today, yesterday, 2 days ago and older", () => {
  assert.deepEqual(visiblePartyTrips(trips, {}).map((x) => x.id), ["today", "yday", "two", "old"]);
});
t("never hides a trip by date for any role (no role argument can bring the 2-day rule back)", () => {
  assert.equal(visiblePartyTrips(trips, { isOwner: false, role: "party_manager" }).length, 4);
});
t("godown trips are still left out", () => assert.ok(!visiblePartyTrips(trips, {}).some((x) => x.id === "godown")));
t("financial year range still applies", () => {
  const r = visiblePartyTrips(trips, { fyRange: { start: day(3), end: day(0) } });
  assert.deepEqual(r.map((x) => x.id), ["today", "yday", "two"]);
});
t("client filter still applies; a trip with no client counts as the default client", () => {
  const ts = [T("a"), T("b", { client: "Other" }), T("c", { client: "" })];
  assert.deepEqual(visiblePartyTrips(ts, { selectedClient: "Shree Cement Kodla", defaultClient: "Shree Cement Kodla" }).map((x) => x.id), ["a", "c"]);
});
t("handles missing list", () => assert.deepEqual(visiblePartyTrips(null, {}), []));
console.log(n + " tests passed");
