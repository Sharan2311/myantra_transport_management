import assert from "node:assert/strict";
import { normalizeUtr, findDuplicateUtr, utrLikePattern, checkUtr, verifyUtr, similarPayment } from "../src/utr_check.js";
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

t("normalizeUtr ignores case and every kind of space", () => {
  assert.equal(normalizeUtr(" abc 123\t"), "ABC123");
  assert.equal(normalizeUtr("ABC 123"), "ABC123");   // non-breaking space (copy-paste from a bank SMS)
  assert.equal(normalizeUtr("abc123"), normalizeUtr("ABC123"));
});
t("normalizeUtr: empty, null, undefined, numbers", () => {
  assert.equal(normalizeUtr(""), ""); assert.equal(normalizeUtr(null), ""); assert.equal(normalizeUtr(undefined), "");
  assert.equal(normalizeUtr(992155592), "992155592");
});
t("normalizeUtr keeps other characters (a different UTR stays different)", () => {
  assert.notEqual(normalizeUtr("ABC-123"), normalizeUtr("ABC123"));
  assert.notEqual(normalizeUtr("ABC123"), normalizeUtr("ABC124"));
});
t("findDuplicateUtr finds the same UTR in a different case / with spaces", () => {
  const pays = [{ id: "1", utr: "SBIN0123456789", date: "2026-11-04", lrNo: "SK1" }, { id: "2", utr: "", date: "x" }];
  assert.equal(findDuplicateUtr(pays, "sbin 0123456789").id, "1");
  assert.equal(findDuplicateUtr(pays, " SBIN0123456789 ").id, "1");
});
t("findDuplicateUtr: no match, blank UTR, blank stored UTRs never match", () => {
  const pays = [{ id: "1", utr: "A1" }, { id: "2", utr: "" }, { id: "3" }, { id: "4", utr: "  " }];
  assert.equal(findDuplicateUtr(pays, "B2"), null);
  assert.equal(findDuplicateUtr(pays, ""), null);
  assert.equal(findDuplicateUtr(pays, "   "), null);
  assert.equal(findDuplicateUtr([], "A1"), null); assert.equal(findDuplicateUtr(null, "A1"), null);
});
t("utrLikePattern lets a database search find case/space variants and escapes wildcards", () => {
  assert.equal(utrLikePattern("ab12"), "%A%B%1%2%");
  assert.equal(utrLikePattern(" a b "), "%A%B%");
  assert.equal(utrLikePattern("A_B%C"), "%A%\\_%B%\\%%C%");
  assert.equal(utrLikePattern(""), null); assert.equal(utrLikePattern(null), null);
});
t("checkUtr: required + blank is refused", () => {
  assert.deepEqual(checkUtr({ utr: "  ", required: true, known: [] }), { ok: false, reason: "blank" });
  assert.deepEqual(checkUtr({ utr: "", required: true, known: [] }), { ok: false, reason: "blank" });
});
t("checkUtr: blank is fine when not required", () => assert.deepEqual(checkUtr({ utr: "", required: false, known: [{ utr: "A" }] }), { ok: true }));
t("checkUtr: a duplicate in ANY of the lists is refused and the earlier payment is returned", () => {
  const r = checkUtr({ utr: "xy 99", required: true, known: [{ id: "a", utr: "Q" }], also: [{ id: "b", utr: "XY99", date: "2026-12-01", lrNo: "SK5" }] });
  assert.equal(r.ok, false); assert.equal(r.reason, "duplicate"); assert.equal(r.dup.id, "b");
});
t("checkUtr: a new UTR passes", () => assert.deepEqual(checkUtr({ utr: "NEW1", required: true, known: [{ utr: "OLD1" }], also: [{ utr: "OLD2" }] }), { ok: true }));
t("checkUtr: lookup failure is its own refusal (the save must not go ahead unchecked)", () => {
  assert.deepEqual(checkUtr({ utr: "A1", required: true, known: [], lookupFailed: true }), { ok: false, reason: "lookup" });
});
t("checkUtr: blank not required and lookup failed does not matter (nothing to check)", () => assert.deepEqual(checkUtr({ utr: "", required: false, known: [], lookupFailed: true }), { ok: true }));
const tA = async (name, fn) => { await fn(); n++; console.log("ok -", name); };
const saved = [{ id: "p1", utr: "HDFCH01453962893", date: "2026-12-05", lrNo: "SKLC4715" }];
await tA("verifyUtr: in the screen list -> duplicate, database not even asked", async () => {
  let asked = 0;
  const r = await verifyUtr({ utr: "hdfch0145 3962893", known: saved, lookup: async () => { asked++; return []; } });
  assert.equal(r.ok, false); assert.equal(r.reason, "duplicate"); assert.equal(asked, 0);
});
await tA("verifyUtr: missing from the screen list but in the database -> duplicate", async () => {
  const r = await verifyUtr({ utr: "HDFCH01453962893", known: [], lookup: async () => saved });
  assert.equal(r.reason, "duplicate"); assert.equal(r.dup.lrNo, "SKLC4715");
});
await tA("verifyUtr: new reference -> ok", async () => assert.deepEqual(await verifyUtr({ utr: "HDFCH0000", known: saved, lookup: async () => [] }), { ok: true }));
await tA("verifyUtr: database error -> refused, never saved unchecked", async () => {
  const r = await verifyUtr({ utr: "X1", known: [], lookup: async () => { throw new Error("offline"); } });
  assert.deepEqual([r.ok, r.reason], [false, "lookup"]);
});
await tA("verifyUtr: the entry's own earlier rows (unconfirmed retry) are not a duplicate", async () => {
  const r = await verifyUtr({ utr: "HDFCH01453962893", known: saved, ownIds: new Set(["p1"]), lookup: async () => saved });
  assert.deepEqual(r, { ok: true });
});
await tA("verifyUtr: blank is fine unless required", async () => {
  assert.deepEqual(await verifyUtr({ utr: "", known: [], lookup: async () => [] }), { ok: true });
  assert.equal((await verifyUtr({ utr: "", required: true, known: [], lookup: async () => [] })).reason, "blank");
});
const rows = [
  { id: "a", utr: "HDFCH01453962893", amount: 6264, date: "2026-12-05", paidTo: "Kolkunda WasimAkram", lrNo: "SKLC4715" },
  { id: "b", utr: "HDFCH01453962893", amount: 342, date: "2026-12-05", paidTo: "Kolkunda WasimAkram", lrNo: "SKLC4719" },
  { id: "c", utr: "HDFCH01453962893", amount: 400, date: "2026-12-05", paidTo: "Kolkunda WasimAkram", lrNo: "SKLC4720" },
  { id: "d", utr: "HDFCH0145396280", amount: 8000, date: "2026-12-05", paidTo: "TULSIRAM NAYAK", lrNo: "SKLC4711" } ];
t("similarPayment: scanner dropped the last digit -> near UTR", () => {
  const r = similarPayment(rows, { utr: "HDFCH0145396289", amount: 7006, paidTo: "WASIMAKRAM", date: "2026-12-05" });
  assert.equal(r.kind, "near-utr"); assert.equal(r.rows.length, 3); assert.equal(r.total, 7006);
});
t("similarPayment: one wrong digit, same length, is near too", () => assert.equal(similarPayment(rows, { utr: "HDFCH01453962898", amount: 1 }).kind, "near-utr"));
t("similarPayment: a different UTR but same total, payee and day -> same money", () => {
  const r = similarPayment(rows, { utr: "BB54N1796", amount: 7006, paidTo: "WASIMAKRAM", date: "2026-12-05" });
  assert.equal(r.kind, "same-amount"); assert.equal(r.total, 7006);
});
t("similarPayment: unrelated payment, different payee or day -> nothing", () => {
  assert.equal(similarPayment(rows, { utr: "XYZ99999999", amount: 7006, paidTo: "SOMEONE ELSE", date: "2026-12-05" }), null);
  assert.equal(similarPayment(rows, { utr: "XYZ99999999", amount: 7006, paidTo: "WASIMAKRAM", date: "2026-12-06" }), null);
  assert.equal(similarPayment(rows, { utr: "", amount: 0 }), null);
});
t("similarPayment: an exact UTR is not 'similar' (that is the duplicate check's job); short refs are never fuzzy", () => {
  assert.equal(similarPayment(rows, { utr: "HDFCH01453962893", amount: 1 }), null);
  assert.equal(similarPayment([{ id: "z", utr: "A1B2", amount: 5 }], { utr: "A1B3", amount: 1 }), null);
});
console.log(n + " tests passed");
