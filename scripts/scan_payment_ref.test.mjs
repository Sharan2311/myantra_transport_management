import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { reconcileReference, arbitrateReference } = createRequire(import.meta.url)("../netlify/functions/scan-payment.js");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok -", name); };
const chars = (s) => s.split("");
t("both reads agree -> accepted", () => assert.deepEqual(reconcileReference({ referenceNo: "HDFCH01453962893" }, { referenceNo: "HDFCH01453962893", characters: chars("HDFCH01453962893"), count: 16 }), { ok: true, referenceNo: "HDFCH01453962893" }));
t("the dropped last digit (the real incident) -> refused", () => {
  const r = reconcileReference({ referenceNo: "HDFCH0145396289" }, { referenceNo: "HDFCH01453962893", characters: chars("HDFCH01453962893"), count: 16 });
  assert.equal(r.ok, false); assert.match(r.why, /disagree/);
});
t("second read drops the digit in both fields consistently but spells it differently -> refused", () => {
  const r = reconcileReference({ referenceNo: "HDFCH01453962893" }, { referenceNo: "HDFCH01453962893", characters: chars("HDFCH0145396289"), count: 16 });
  assert.equal(r.ok, false);
});
t("count that does not match the length -> refused", () => assert.equal(reconcileReference({ referenceNo: "HDFCH0145396289" }, { referenceNo: "HDFCH0145396289", count: 16 }).ok, false));
t("second read failed or empty -> refused, never silently trusted", () => {
  assert.equal(reconcileReference({ referenceNo: "A1B2C3D4" }, null).ok, false);
  assert.equal(reconcileReference({ referenceNo: "A1B2C3D4" }, { referenceNo: null }).ok, false);
  assert.equal(reconcileReference({ referenceNo: "" }, { referenceNo: "A1" }).ok, false);
});
t("spaces and case do not matter", () => assert.equal(reconcileReference({ referenceNo: " hdfch 0145 " }, { referenceNo: "HDFCH0145" }).ok, true));
const good = (r) => ({ referenceNo: r, characters: chars(r), count: r.length });
t("tie-break: strong read equals the cheap read that was right -> accepted with the strong value", () => {
  const r = arbitrateReference({ referenceNo: "HDFCH0145396289" }, good("HDFCH01453962893"), good("HDFCH01453962893"));
  assert.deepEqual(r, { ok: true, referenceNo: "HDFCH01453962893" });
});
t("tie-break: strong read matches the OTHER cheap read -> accepted too", () => assert.equal(arbitrateReference({ referenceNo: "HDFCH01453962893" }, good("HDFCH0145396289"), good("HDFCH01453962893")).ok, true));
t("tie-break: strong read disagrees with both -> refused", () => assert.equal(arbitrateReference({ referenceNo: "HDFCH0145396289" }, good("HDFCH01453962893"), good("HDFCH01453962898")).ok, false));
t("tie-break: strong read failed, or fails its own spelling check -> refused", () => {
  assert.equal(arbitrateReference({ referenceNo: "A" }, good("B"), null).ok, false);
  assert.equal(arbitrateReference({ referenceNo: "HDFCH0145396289" }, good("HDFCH01453962893"), { referenceNo: "HDFCH01453962893", characters: chars("HDFCH0145396289"), count: 16 }).ok, false);
});
console.log(n + " tests passed");
