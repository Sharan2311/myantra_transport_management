// Run: node scripts/pay_selected.test.mjs
import assert from "node:assert/strict";
import { pouchHoldOf, payableAfterSkips, payEligible, paySelectionTotal, payOrder, allocateTotal, splitReduction, reductionCheck, pickTripsForAmount, settleDecision } from "../src/pay_selected_logic.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

// The real case: request ₹16,452 for a party trip carrying a ₹700 pouch hold
const trip = (o = {}) => ({ id: "t", orderType: "party", gross: 21000, advance: 2400, tafal: 0, dieselEstimate: 0, shortage: 0, givenRate: 800,
  shortageRecovery: 1448, loanRecovery: 0, pouchBalance: 700, pouchReleased: false, paidSoFar: 0, balance: 16452, pouchHold: 700, ...o });

t("pouch hold: unreleased party trip holds the pouch", () => assert.equal(pouchHoldOf(trip()), 700));
t("pouch hold: released party pouch is not held", () => assert.equal(pouchHoldOf(trip({ pouchReleased: true, pouchHold: undefined })), 0));
t("pouch hold: a godown trip with no hold saved holds nothing", () => assert.equal(pouchHoldOf(trip({ orderType: "godown", pouchBalance: 0, pouchHold: undefined })), 0));
t("hold on all vehicles: a godown trip saved with a hold is held until released", () => {
  assert.equal(pouchHoldOf(trip({ orderType: "godown", pouchBalance: 1000, pouchHold: undefined })), 1000);
  assert.equal(pouchHoldOf(trip({ orderType: "godown", pouchBalance: 1000, pouchReleased: true, pouchHold: undefined })), 0);
  // (Pay Selected itself no longer holds it — see "Pay Selected pays the pouch" below)
});

t("Pay Selected pays the pouch: the payable is the full balance, nothing is held back (owner, Dec 2026)", () => {
  const p = payableAfterSkips(trip(), {});
  assert.equal(p.payable, 16452 + 700);          // the old held amount is now paid out
  assert.equal(p.payable, trip().balance + trip().pouchHold);
});

t("an unreleased pouch makes no difference to what Pay Selected pays", () => {
  assert.equal(payableAfterSkips(trip({ pouchReleased: false }), {}).payable, payableAfterSkips(trip({ pouchReleased: true }), {}).payable);
  assert.equal(payableAfterSkips(trip({ pouchHold: undefined }), {}).payable, 16452 + 700);
});

t("holdPouch:true keeps the old behaviour for the flows that still hold the pouch for the first payment", () => {
  const h = { holdPouch: true };
  assert.equal(payableAfterSkips(trip(), {}, h).payable, 16452);
  assert.equal(payableAfterSkips(trip(), {}, h).payable, trip().balance);
  assert.equal(payableAfterSkips(trip({ pouchReleased: true, pouchHold: undefined }), {}, h).payable, 16452 + 700);
  assert.equal(payableAfterSkips(trip({ pouchHold: undefined }), {}, h).payable, 16452);
  assert.equal(payableAfterSkips(trip(), { shortage: true }, h).payable, 16452 + 1448);
});

t("skipping a deduction raises the payable by exactly that deduction", () => {
  assert.equal(payableAfterSkips(trip(), { shortage: true }).payable, 16452 + 700 + 1448);
});

t("money already paid is subtracted", () => {
  assert.equal(payableAfterSkips(trip({ paidSoFar: 5000, balance: 11452 }), {}).payable, 11452 + 700);
});

t("never negative", () => {
  assert.equal(payableAfterSkips(trip({ paidSoFar: 99999 }), {}).payable, 0);
});

t("godown trip: unchanged behaviour", () => {
  const g = trip({ orderType: "godown", pouchBalance: 0, pouchHold: 0, balance: 17152 });
  assert.equal(payableAfterSkips(g, {}).payable, 17152);   // same as before: no pouch on it
});

t("several selected trips: sum equals the sum of full balances (pouch included)", () => {
  const list = [trip(), trip({ id: "u", balance: 16452 })];
  assert.equal(list.reduce((s, x) => s + payableAfterSkips(x, {}).payable, 0), 2 * 17152);
});

t("By Employee selection: every trip with a balance is eligible, settled or not (balance = the plain balance, pouch included)", () => {
  const trips = [{ id: "a", balancePlain: 100, balance: 100 }, { id: "b", balancePlain: 0, balance: 0 }, { id: "c", balancePlain: 50, balance: 0, driverSettled: true }, { id: "d", balancePlain: 25, balance: 10 }, { id: "e", balancePlain: 0.004, balance: 0 }];
  assert.deepEqual(payEligible(trips).map(x => x.id), ["a", "c", "d"]);
  assert.equal(paySelectionTotal(trips, new Set(["a", "b", "c", "d", "e"])), 175);
  assert.equal(paySelectionTotal(trips, new Set(["d"])), 25);
  assert.equal(paySelectionTotal(trips, new Set()), 0);
});

t("Pay Selected order: oldest first, then created time", () => {
  const o = payOrder([{ id: "x", date: "2026-10-02", createdAt: "1" }, { id: "y", date: "2026-10-01", createdAt: "9" }, { id: "z", date: "2026-10-01", createdAt: "2" }]);
  assert.deepEqual(o.map(x => x.id), ["z", "y", "x"]);
});

t("allocateTotal fills oldest first and reports what does not fit", () => {
  const items = [{ id: "a", payable: 100 }, { id: "b", payable: 200 }, { id: "c", payable: 50 }];
  assert.deepEqual(allocateTotal(items, 250), { alloc: { a: 100, b: 150 }, unallocated: 0 });
  assert.equal(allocateTotal(items, 400).unallocated, 50);
  assert.deepEqual(allocateTotal(items, 0).alloc, {});
});

t("splitReduction: reductions from the oldest trips first, bank covers the rest, every trip still sums to its allocation", () => {
  const alloc = { a: 100, b: 200, c: 50 };
  const r = splitReduction(alloc, ["a", "b", "c"], 150);
  assert.deepEqual(r.red, { a: 100, b: 50 });
  assert.deepEqual(r.bank, { b: 150, c: 50 });
  for (const id of ["a", "b", "c"]) assert.equal((r.red[id] || 0) + (r.bank[id] || 0), alloc[id]);
  assert.deepEqual(splitReduction(alloc, ["a", "b", "c"], 0).red, {});
  assert.deepEqual(splitReduction(alloc, ["a", "b", "c"], 350).bank, {});
});

t("example: 50,000 ticked, wallet 10,000 + loan 5,000 -> bank 35,000", () => {
  const items = [{ id: "a", payable: 30000 }, { id: "b", payable: 20000 }];
  const { alloc } = allocateTotal(items, 50000);
  const { red, bank } = splitReduction(alloc, ["a", "b"], 15000);
  assert.equal(Object.values(red).reduce((x, y) => x + y, 0), 15000);
  assert.equal(Object.values(bank).reduce((x, y) => x + y, 0), 35000);
});

t("reductionCheck: loan over due, wallet zero, and over-settling are rejected", () => {
  const base = { loanDue: 5000, walletBal: -3000, loanRed: 0, walletRed: 0, settle: 100, totalPayable: 100 };
  assert.equal(reductionCheck(base).ok, true);
  assert.equal(reductionCheck({ ...base, loanRed: 5001 }).ok, false);
  assert.equal(reductionCheck({ ...base, walletBal: 0, walletRed: 10 }).ok, false);
  assert.equal(reductionCheck({ ...base, settle: 200 }).ok, false);
  assert.equal(reductionCheck({ ...base, loanRed: -1 }).ok, false);
  assert.equal(reductionCheck({ ...base, walletBal: 1176, walletRed: 2000, settle: 2000, totalPayable: 2000 }).ok, true);
});


// ── Enter an amount: the oldest trips are picked until it is covered; the last one is part-paid ──
const items = [{ id: "a", payable: 1000 }, { id: "b", payable: 2000 }, { id: "c", payable: 1000 }, { id: "d", payable: 500 }];
t("pickTripsForAmount: an exact sum picks whole trips only", () => {
  const r = pickTripsForAmount(items, 3000);
  assert.deepEqual([...r.ids], ["a", "b"]); assert.equal(r.part, null); assert.equal(r.short, 0);
});
t("pickTripsForAmount: an amount between trips part-pays the last one", () => {
  const r = pickTripsForAmount(items, 3400);
  assert.deepEqual([...r.ids], ["a", "b", "c"]);
  assert.deepEqual(r.part, { id: "c", pay: 400, of: 1000 });
});
t("pickTripsForAmount: more than everything picks all trips and reports the shortfall", () => {
  const r = pickTripsForAmount(items, 5000);
  assert.deepEqual([...r.ids], ["a", "b", "c", "d"]); assert.equal(r.part, null); assert.equal(r.short, 500);
});
t("pickTripsForAmount: zero, empty or junk amount picks nothing", () => {
  for (const v of [0, "", null, undefined, "abc", -5]) { const r = pickTripsForAmount(items, v); assert.equal(r.ids.size, 0); assert.equal(r.part, null); }
});
t("pickTripsForAmount: trips with nothing payable are skipped", () => {
  const r = pickTripsForAmount([{ id: "z", payable: 0 }, { id: "a", payable: 100 }], 50);
  assert.deepEqual([...r.ids], ["a"]); assert.deepEqual(r.part, { id: "a", pay: 50, of: 100 });
});
t("pickTripsForAmount: the picked allocation agrees with allocateTotal", () => {
  const r = pickTripsForAmount(items, 3400); const al = allocateTotal(items.filter(i => r.ids.has(i.id)), 3400);
  assert.equal(al.unallocated, 0); assert.deepEqual(al.alloc, { a: 1000, b: 2000, c: 400 });
});
t("pickTripsForAmount: pennies are rounded, no float dust", () => {
  const r = pickTripsForAmount([{ id: "a", payable: 0.1 }, { id: "b", payable: 0.2 }], 0.3); assert.deepEqual([...r.ids], ["a", "b"]); assert.equal(r.part, null);
});

// ── What happens to a trip after a payment (settled trips are reopened, then settled again at zero) ──
t("settleDecision: an open trip paid to zero is settled", () => assert.equal(settleDecision({ netDue: 1000, paidBefore: 400, paidNow: 600, wasSettled: false }), "settle"));
t("settleDecision: an open trip part-paid stays open", () => assert.equal(settleDecision({ netDue: 1000, paidBefore: 0, paidNow: 600, wasSettled: false }), "keep"));
t("settleDecision: a settled trip paid to zero is settled again", () => assert.equal(settleDecision({ netDue: 1000, paidBefore: 0, paidNow: 1000, wasSettled: true }), "settle"));
t("settleDecision: a settled trip only part-paid is reopened", () => assert.equal(settleDecision({ netDue: 1000, paidBefore: 0, paidNow: 400, wasSettled: true }), "reopen"));
t("settleDecision: within 50 paise of zero counts as paid in full", () => assert.equal(settleDecision({ netDue: 1000, paidBefore: 0, paidNow: 999.6, wasSettled: false }), "settle"));

console.log(n + " tests passed");
