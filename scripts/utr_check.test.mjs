import assert from "node:assert/strict";
import { normalizeUtr, findDuplicateUtr, utrLikePattern, checkUtr } from "../src/utr_check.js";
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
console.log(n + " tests passed");
