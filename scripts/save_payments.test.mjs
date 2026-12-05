// Run: node scripts/save_payments.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { newSaveId, buildSave, savedAfterAll, isDupRefusal, saveThenApply } from "../src/save_payments.js";

const tests = []; const test = (n, f) => tests.push([n, f]);
const META = { createdBy: "owner", createdAt: "05/12/26, 5:00 pm" };
const LINES = [{ id: "A", tripId: "T1", amount: 100, utr: "HDFC1", date: "2026-12-05" }, { id: "B", tripId: "T2", amount: 50, utr: "HDFC1", date: "2026-12-05" }];
let seq = 0; const ids = () => "S" + (++seq);

test("save ids are unique", () => assert.equal(new Set(Array.from({ length: 2000 }, newSaveId)).size, 2000));
test("every line of one save carries the same save id, user and time", () => {
  const s = buildSave(LINES, META, null, ids);
  assert.equal(s.rows.length, 2);
  assert.ok(s.rows[0].saveId); assert.equal(s.rows[0].saveId, s.rows[1].saveId);
  assert.equal(s.rows[0].createdBy, "owner"); assert.equal(s.rows[1].createdAt, META.createdAt);
});
test("two saves by the same user in the same minute get different save ids", () => {
  assert.notEqual(buildSave(LINES, META, null, ids).rows[0].saveId, buildSave(LINES, META, null, ids).rows[0].saveId);
});
test("trying the same unsaved entry again re-sends the same rows (cannot pay twice)", () => {
  const first = buildSave(LINES, META, null, ids);
  const again = buildSave(LINES.map((l, i) => ({ ...l, id: "NEW" + i })), { ...META, createdAt: "later" }, first, ids);
  assert.deepEqual(again.rows, first.rows);
});
test("a changed entry is a new save", () => {
  const first = buildSave(LINES, META, null, ids);
  const changed = buildSave([{ ...LINES[0], amount: 101 }, LINES[1]], META, first, ids);
  assert.notEqual(changed.rows[0].saveId, first.rows[0].saveId);
});

test("an unconfirmed save that later shows up from the database is recognised, so it is not acted on twice", () => {
  const a = buildSave(LINES, META, null, ids);
  assert.equal(savedAfterAll(a, a, [{ id: "A" }, { id: "B" }]), true);
  assert.equal(savedAfterAll(a, a, [{ id: "A" }]), false);
  assert.equal(savedAfterAll(a, null, [{ id: "A" }, { id: "B" }]), false);
});

const run = async (dbImpl) => {
  const calls = [];
  const r = await saveThenApply({
    rows: buildSave(LINES, META, null, ids).rows,
    saveBatch: async rows => { calls.push(["db", rows.length]); await dbImpl(); calls.push(["db done"]); },
    apply: rows => calls.push(["apply", rows.length]),
  });
  return { r, calls };
};
test("all lines go to the database in one go, and the app acts only after it accepts them", async () => {
  const { r, calls } = await run(async () => {});
  assert.equal(r.ok, true);
  assert.deepEqual(calls, [["db", 2], ["db done"], ["apply", 2]]);
});
test("a refused (duplicate) payment: nothing is applied — no settle, no request closed, no advice", async () => {
  const { r, calls } = await run(async () => { throw Object.assign(new Error("Duplicate UTR (unique reference rule): HDFC1 is already recorded on LR X"), { code: "23505" }); });
  assert.equal(r.ok, false); assert.equal(r.reason, "duplicate"); assert.match(r.message, /already recorded/);
  assert.deepEqual(calls, [["db", 2]]);
});
test("any other failed save: nothing is applied and the reason is returned", async () => {
  const { r, calls } = await run(async () => { throw new TypeError("Failed to fetch"); });
  assert.equal(r.ok, false); assert.equal(r.reason, "failed"); assert.equal(r.message, "Failed to fetch");
  assert.deepEqual(calls, [["db", 2]]);
});
test("saved but a follow-up step breaks: reported as saved, with the follow-up error", async () => {
  const r = await saveThenApply({ rows: [LINES[0]], saveBatch: async () => {}, apply: () => { throw new Error("boom"); } });
  assert.equal(r.ok, true); assert.equal(r.applyError, "boom");
});
test("duplicate refusals are recognised", () => {
  assert.ok(isDupRefusal({ code: "23505" })); assert.ok(isDupRefusal({ message: "violates unique constraint" }));
  assert.ok(!isDupRefusal({ message: "Failed to fetch" })); assert.ok(!isDupRefusal(null));
});

// ── wiring: the three payment screens must go through the save-first helper ─────────────────────────────────
const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const db = readFileSync(new URL("../src/db.js", import.meta.url), "utf8");
const body = (from, to) => { const a = app.indexOf(from), b = app.indexOf(to, a + 1); assert.ok(a > 0 && b > a, from); return app.slice(a, b); };
for (const [name, from, to] of [
  ["single-LR screen", "const savePayment = async (t)", "const saveMultiPayment"],
  ["multi-LR / bulk settle", "const saveMultiPayment", "const paySelectedTrips"],
  ["Pay Selected", "const paySelectedTrips", "const deleteDriverPay"],
]) test(`${name}: saves first, never puts an unsaved payment on screen`, () => {
  const s = body(from, to);
  assert.match(s, /commitPayments\(/);
  assert.doesNotMatch(s, /setDriverPays\(|DB\.saveDriverPay\(/);
});
test("single-LR screen settles, closes requests and records advice only inside the after-save step", () => {
  const s = body("const savePayment = async (t)", "const saveMultiPayment");
  const apply = s.indexOf("apply:");
  for (const call of ["autoSettle(", "markRequestsDoneForLR(", "recordAdvice("]) assert.ok(s.indexOf(call) > apply, call);
});
test("saved rows are added to the screen without being saved a second time (or deleted)", () => {
  assert.match(app, /addSavedDriverPays/);
  assert.match(body("const addSavedDriverPays", "const dbSetExpenses"), /setDriverPays\(/);
  assert.doesNotMatch(body("const addSavedDriverPays", "const dbSetExpenses"), /DB\./);
});
test("the save id is sent to and read from the database, and a batch is one statement", () => {
  assert.match(db, /save_id: p\.saveId/); assert.match(db, /saveId: r\.save_id/);
  assert.match(db, /saveDriverPayBatch:/);
});

let ok = 0;
for (const [n, f] of tests) { try { await f(); console.log("ok -", n); ok++; } catch (e) { console.log("not ok -", n, "—", e.message.split("\n")[0]); process.exitCode = 1; } }
console.log(`${ok}/${tests.length} tests passed`);
