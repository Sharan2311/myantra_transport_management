// Run: node scripts/murum_setup.test.mjs
import assert from "node:assert/strict";
import * as S from "../src/murum_setup.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

t("names: same name in any case or spacing is refused, the record being edited is ignored", () => {
  const list = [{ id: "1", name: "Ravi Kumar" }, { id: "2", name: "Shankar" }];
  assert.equal(S.nameTaken(list, "  ravi  kumar ", null), true);
  assert.equal(S.nameTaken(list, "Ravi Kumar", "1"), false);
  assert.equal(S.nameTaken(list, "New Name", null), false);
  assert.equal(S.nameTaken(list, "", null), false);
});

t("vehicles: the truck number is compared without spaces or case, one vehicle per number", () => {
  const vs = [{ id: "V1", truckNo: "KA 28 AA 3851" }];
  assert.equal(S.findVehicleByTruck(vs, "ka28aa3851").id, "V1");
  assert.equal(S.findVehicleByTruck(vs, "KA-28-AA-3851"), null);       // a dash is a different spelling: shown as new, owner sees the list
  assert.equal(S.findVehicleByTruck(vs, "KA 28 AA 3851", "V1"), null);
  assert.equal(S.truckProblem("KA28", vs, null), "Enter the complete truck number (at least 6 characters).");
  assert.match(S.truckProblem("KA28AA3851", vs, null), /already added/i);
  assert.equal(S.truckProblem("KA28AB1111", vs, null), "");
});

t("contract: company, a name and a quantity above zero are needed", () => {
  assert.match(S.contractProblem({ companyId: "", name: "x", totalTons: "25000" }), /company/i);
  assert.match(S.contractProblem({ companyId: "C", name: " ", totalTons: "25000" }), /name/i);
  assert.match(S.contractProblem({ companyId: "C", name: "x", totalTons: "0" }), /quantity/i);
  assert.match(S.contractProblem({ companyId: "C", name: "x", totalTons: "abc" }), /quantity/i);
  assert.equal(S.contractProblem({ companyId: "C", name: "Murum 25000", totalTons: "25000" }), "");
});

const base = { kind: "owner", rate: "130", effectiveFrom: "2026-12-25", contractId: "K1", sourceId: "" };
t("rate: needs a date, a number, and the right scope for its kind", () => {
  assert.equal(S.rateProblem(base, [], null), "");
  assert.match(S.rateProblem({ ...base, effectiveFrom: "" }, [], null), /date/i);
  assert.match(S.rateProblem({ ...base, rate: "" }, [], null), /rate/i);
  assert.match(S.rateProblem({ ...base, rate: "-5" }, [], null), /rate/i);
  assert.match(S.rateProblem({ ...base, contractId: "" }, [], null), /contract/i);
  assert.match(S.rateProblem({ kind: "material", rate: "20", effectiveFrom: "2026-12-25", contractId: "", sourceId: "" }, [], null), /source/i);
  assert.equal(S.rateProblem({ kind: "material", rate: "20", effectiveFrom: "2026-12-25", contractId: "", sourceId: "S1" }, [], null), "");
  assert.match(S.rateProblem({ ...base, kind: "bogus" }, [], null), /kind/i);
});
t("rate: company and owner rates must be above zero, material/loading/royalty may be zero", () => {
  assert.match(S.rateProblem({ ...base, kind: "company", rate: "0" }, [], null), /above zero/i);
  assert.match(S.rateProblem({ ...base, rate: "0" }, [], null), /above zero/i);
  for (const k of ["material", "loading", "royalty"]) assert.equal(S.rateProblem({ kind: k, rate: "0", effectiveFrom: "2026-12-25", contractId: "", sourceId: "S1" }, [], null), "");
});
t("rate: a second rate starting on the same date for the same thing is refused (it would be ambiguous), edit ignores itself", () => {
  const ex = [{ id: "R1", kind: "owner", contractId: "K1", sourceId: "", rate: 130, effectiveFrom: "2026-12-25" }];
  assert.match(S.rateProblem(base, ex, null), /already starts on that date/i);
  assert.equal(S.rateProblem(base, ex, "R1"), "");
  assert.equal(S.rateProblem({ ...base, effectiveFrom: "2027-01-05" }, ex, null), "");
  assert.equal(S.rateProblem({ ...base, contractId: "K2" }, ex, null), "");           // other contract
  assert.equal(S.rateProblem({ ...base, kind: "company" }, ex, null), "");            // other kind
});

t("rate history: newest first, the rate in force today is marked, future ones are marked as upcoming", () => {
  const rs = [
    { id: "R1", kind: "owner", contractId: "K1", rate: 130, effectiveFrom: "2026-12-25" },
    { id: "R2", kind: "owner", contractId: "K1", rate: 140, effectiveFrom: "2027-01-10" },
    { id: "R3", kind: "owner", contractId: "K1", rate: 125, effectiveFrom: "2026-11-01" },
    { id: "R4", kind: "owner", contractId: "K2", rate: 999, effectiveFrom: "2026-12-25" },
  ];
  const h = S.rateHistory(rs, "owner", "K1", "2026-12-30");
  assert.deepEqual(h.map(x => x.id), ["R2", "R1", "R3"]);
  assert.deepEqual(h.map(x => x.state), ["upcoming", "current", "past"]);
  assert.deepEqual(S.rateHistory([], "owner", "K1", "2026-12-30"), []);
  assert.equal(S.rateHistory(rs, "owner", "K1", "2026-10-01").some(x => x.state === "current"), false);   // before the first rate
});

t("owner change: closes the old period the day before, adds the new one, updates the vehicle's current owner", () => {
  const v = { id: "V1", truckNo: "KA28AA3851", ownerId: "O1" };
  const hist = [{ id: "H1", vehicleId: "V1", ownerId: "O1", fromDate: "2026-12-01", toDate: "" }];
  const p = S.ownerChangePlan(v, hist, "O2", "2026-12-27", () => "H2");
  assert.deepEqual(p.vehicle, { ...v, ownerId: "O2" });
  assert.deepEqual(p.closed, [{ ...hist[0], toDate: "2026-12-26" }]);
  assert.deepEqual(p.added, { id: "H2", vehicleId: "V1", ownerId: "O2", fromDate: "2026-12-27", toDate: "" });
  assert.equal(S.ownerChangeProblem(v, hist, "O1", "2026-12-27"), "This vehicle already belongs to that owner.");
  assert.match(S.ownerChangeProblem(v, hist, "O2", "2026-11-30"), /after/i);
  assert.match(S.ownerChangeProblem(v, hist, "", "2026-12-27"), /owner/i);
  assert.match(S.ownerChangeProblem(v, hist, "O2", ""), /date/i);
  assert.equal(S.ownerChangeProblem(v, hist, "O2", "2026-12-27"), "");
  // a vehicle with no history yet (first owner set when it was added) gets a first period too, so the history is complete
  const p2 = S.ownerChangePlan(v, [], "O2", "2026-12-27", () => "H9");
  assert.equal(p2.added.ownerId, "O2"); assert.equal(p2.closed.length, 0);
});

t("source: payees are optional, but a payee id must exist", () => {
  const payees = [{ id: "P1", name: "Landowner" }];
  assert.equal(S.sourceProblem({ name: "Quarry A", materialPayeeId: "P1", loadingPayeeId: "", royaltyPayeeId: "" }, payees, [], null), "");
  assert.match(S.sourceProblem({ name: "", materialPayeeId: "" }, payees, [], null), /name/i);
  assert.match(S.sourceProblem({ name: "Quarry A", materialPayeeId: "GONE" }, payees, [], null), /payee/i);
  assert.match(S.sourceProblem({ name: "Quarry A" }, payees, [{ id: "S1", name: "quarry a" }], null), /already exists/i);
});

console.log(`\n${n} tests passed`);
