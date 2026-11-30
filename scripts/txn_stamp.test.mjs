import assert from "node:assert/strict";
import { stamp, addedLabel } from "../src/txn_stamp.js";
const tests = []; const test = (n, f) => tests.push([n, f]);
const U = { name: "Incharge", username: "incharge" };
test("stamp records when and by whom, as an ISO time", () => {
  const s = stamp(() => U, new Date("2026-05-04T13:46:00Z"));
  assert.equal(s.addedAt, "2026-05-04T13:46:00.000Z"); assert.equal(s.addedBy, "Incharge");
});
test("stamp falls back to username, then to nothing", () => {
  assert.equal(stamp(() => ({ username: "u1" })).addedBy, "u1");
  assert.equal(stamp(() => ({})).addedBy, undefined);
});
test("stamp never throws when the user is not available", () => {
  const s = stamp(() => { throw new ReferenceError("user is not defined"); });
  assert.ok(s.addedAt); assert.equal(s.addedBy, undefined);
});
test("label shows the day, time in India time, and who", () => {
  assert.equal(addedLabel({ addedAt: "2026-05-04T13:46:00.000Z", addedBy: "Incharge" }), "Added 4 May 2026, 7:16 pm · Incharge");
});
test("label without a person", () => assert.equal(addedLabel({ addedAt: "2026-11-30T15:30:00.000Z" }), "Added 30 Nov 2026, 9:00 pm"));
test("old entries without a stamp say so instead of guessing", () => {
  assert.equal(addedLabel({ id: "x" }), "Added: not recorded (older entry)");
  assert.equal(addedLabel(null), "");
});
test("a bad date does not break the label", () => assert.equal(addedLabel({ addedAt: "not a date" }), "Added: not recorded (older entry)"));
let ok = 0;
for (const [n, f] of tests) { try { await f(); console.log("ok -", n); ok++; } catch (e) { console.log("not ok -", n, e.message); process.exit(1); } }
console.log(ok + " tests passed");
