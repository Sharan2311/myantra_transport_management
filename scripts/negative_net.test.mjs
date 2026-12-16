// Run: node scripts/negative_net.test.mjs — negative net is covered from tafal, then pouch; nothing else is touched.
import assert from "node:assert/strict";
import { coverNegativeNet as c, mergeCover, coverText } from "../src/negative_net.js";
let k = 0; const t = (name, fn) => { fn(); k++; console.log("ok -", name); };
t("net not negative -> nothing changes", () => {
  const r = c({ net: 500, tafal: 100, pouch: 700 });
  assert.deepEqual([r.tafal, r.pouch, r.tafalCut, r.pouchCut, r.short], [100, 700, 0, 0, 0]);
  assert.equal(c({ net: 0, tafal: 100, pouch: 700 }).tafalCut, 0);
});
t("small shortfall is taken from tafal only", () => {
  const r = c({ net: -60, tafal: 100, pouch: 700 });
  assert.deepEqual([r.tafal, r.pouch, r.tafalCut, r.pouchCut, r.short, r.netAfter], [40, 700, 60, 0, 0, 0]);
});
t("tafal goes to 0 first, then pouch takes the rest", () => {
  const r = c({ net: -250, tafal: 100, pouch: 700 });
  assert.deepEqual([r.tafal, r.pouch, r.tafalCut, r.pouchCut, r.short], [0, 550, 100, 150, 0]);
});
t("still negative after tafal and pouch -> short is what remains", () => {
  const r = c({ net: -1000, tafal: 100, pouch: 700 });
  assert.deepEqual([r.tafal, r.pouch, r.short, r.netAfter], [0, 0, 200, -200]);
});
t("released pouch is not touched", () => {
  const r = c({ net: -250, tafal: 100, pouch: 700, pouchReleased: true });
  assert.deepEqual([r.tafal, r.pouch, r.pouchCut, r.short], [0, 700, 0, 150]);
});
t("no tafal and no pouch -> everything stays short", () => {
  const r = c({ net: -90, tafal: 0, pouch: 0 });
  assert.deepEqual([r.tafalCut, r.pouchCut, r.short], [0, 0, 90]);
});
t("blank / missing values behave as 0", () => {
  const r = c({ net: -30, tafal: undefined, pouch: "50" });
  assert.deepEqual([r.pouch, r.pouchCut, r.short], [20, 30, 0]);
});
t("paise are not lost", () => {
  const r = c({ net: -10.5, tafal: 100, pouch: 0 });
  assert.equal(r.tafalCut, 10.5); assert.equal(r.tafal, 89.5);
});
t("mergeCover keeps running totals across edits", () => {
  const a = mergeCover(null, c({ net: -60, tafal: 100, pouch: 700 }), { by: "owner", at: "t1" });
  const b = mergeCover(a, c({ net: -500, tafal: 40, pouch: 700 }), { by: "owner", at: "t2" });
  assert.deepEqual([a.tafalCut, b.tafalCut, b.pouchCut, b.at], [60, 100, 460, "t2"]);
});
t("mergeCover with nothing cut keeps the earlier record", () => {
  const a = { tafalCut: 60, pouchCut: 0, short: 0, by: "o", at: "t" };
  assert.equal(mergeCover(a, c({ net: 10, tafal: 5, pouch: 5 })), a);
  assert.equal(mergeCover(null, c({ net: 10, tafal: 5, pouch: 5 })), null);
});
t("text says what changed and whether it is covered", () => {
  assert.equal(coverText(mergeCover(null, c({ net: -250, tafal: 100, pouch: 700 }))), "Net was negative: tafal reduced by ₹100, pouch reduced by ₹150; trip now covered");
  assert.ok(coverText({ tafalCut: 100, pouchCut: 700, short: 200 }).endsWith("still short ₹200"));
  assert.equal(coverText(null), "");
});
// Diesel attach: the wallet debit (net pay without pouch) is only for what tafal and pouch could not cover.
import { attachPatch } from "../src/diesel_autoattach.js";
t("attach: covered by tafal+pouch -> no wallet debit; short -> debit is exactly the short", () => {
  const trip = { id: "T1", lrNo: "L1", truckNo: "K1", qty: 10, givenRate: 1000, tafal: 100, advance: 0, shortageRecovery: 0, loanRecovery: 0, dieselEstimate: 0, cashEmpId: "E1" };
  const pouch = 700;
  const run = (diesel) => {
    const net = 10000 - trip.tafal - diesel - pouch;               // the trip net (pouch is a deduction)
    const cut = c({ net, tafal: trip.tafal, pouch });
    const xd = attachPatch({ id: "R", amount: diesel, indentNo: 1 }, { ...trip, tafal: cut.tafal }, {}).xd;
    return { cut, xd };
  };
  let r = run(9500);   // net -300: tafal 100 + pouch 200
  assert.deepEqual([r.cut.tafalCut, r.cut.pouchCut, r.cut.short], [100, 200, 0]); assert.equal(r.xd, null);
  r = run(10050);      // net -850: tafal 100 + pouch 700, short 50
  assert.deepEqual([r.cut.short], [50]); assert.equal(r.xd.amount, 50);
  r = run(8000);       // positive net: nothing cut, no debit
  assert.deepEqual([r.cut.tafalCut, r.cut.pouchCut], [0, 0]); assert.equal(r.xd, null);
});
console.log(k + " tests passed (total)");
