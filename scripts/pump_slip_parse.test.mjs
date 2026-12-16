// Run: node scripts/pump_slip_parse.test.mjs — the pump-slip scan must survive extra text around the JSON the AI returns.
import assert from "node:assert/strict";
import { parsePumpSlipEntries } from "../src/pump_slip_parse.js";
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok -", name); };
const ROW = '{"truckNo":"KA32D2753","indentNo":"25748","date":"2026-03-05","hsd":31596,"advance":3000}';
t("plain JSON array", () => assert.equal(parsePumpSlipEntries(`[${ROW}]`)[0].truckNo, "KA32D2753"));
t("```json fences", () => assert.equal(parsePumpSlipEntries("```json\n[" + ROW + "]\n```").length, 1));
t("text before and after the array", () => assert.equal(parsePumpSlipEntries("Here are the rows:\n[" + ROW + "]\n\nNote: total row skipped.").length, 1));
t("brackets inside strings do not confuse it", () => {
  const r = parsePumpSlipEntries('[{"truckNo":"KA32D2753","indentNo":"A]B[","hsd":1,"advance":0}] trailing [x]');
  assert.equal(r[0].indentNo, "A]B[");
});
t("the exact failing shape: [] then blank lines then an explanation -> clear 'no rows' error, not a JSON error", () => {
  assert.throws(() => parsePumpSlipEntries("[]\n\n\nThis image is a bank payment confirmation, not a pump slip."), (e) => /no truck rows/i.test(e.message) && !/JSON/.test(e.message));
});
t("no array at all -> clear error", () => assert.throws(() => parsePumpSlipEntries("Sorry, I cannot read this image."), /no truck rows/i));
t("empty text -> clear error", () => assert.throws(() => parsePumpSlipEntries(""), /no truck rows/i));
t("a single object (not an array) is accepted as one row", () => assert.equal(parsePumpSlipEntries(ROW).length, 1));
t("broken JSON inside the array -> says the AI answer could not be read, so the user retries", () => assert.throws(() => parsePumpSlipEntries('[{"truckNo":"KA32D2753",,}]'), /could not be read/i));
console.log(n + " tests passed");
// A bank receipt (no truck rows) is flagged so the screen can read it as a payment instead.
{
  for (const txt of ["[]", "I see a bank receipt, no trucks."]) {
    let err; try { parsePumpSlipEntries(txt); } catch (e) { err = e; }
    assert.ok(err && err.noRows === true, txt);
  }
  let bad; try { parsePumpSlipEntries("[{\"a\": }]"); } catch (e) { bad = e; }
  assert.ok(bad && !bad.noRows);
  console.log("ok - no rows is flagged so a receipt can be tried as a payment");
}
