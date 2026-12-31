// Run: node scripts/diesel_trip_choice.test.mjs — the "pick the trip" step every diesel confirmation goes through.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const require = createRequire(import.meta.url);
const { buildSync } = require("esbuild");
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("ok -", name); };
const dir = join(process.cwd(), "node_modules", ".cache", "dtc-test"); mkdirSync(dir, { recursive: true });
const out = join(dir, "choice.mjs");
buildSync({ entryPoints: ["src/trip_choice.jsx"], bundle: true, format: "esm", platform: "node", outfile: out, external: ["react"], loader: { ".js": "jsx", ".jsx": "jsx" }, jsx: "transform", jsxFactory: "React.createElement" });
const { resolveTripChoice, __setTripChoiceHost } = await import(pathToFileURL(out).href);
const req = { id: "R", truckNo: "TS34TA5400", indentNo: 2403 };
const c = (id) => ({ id, lrNo: "L" + id, date: "2026-12-01", diNo: "1", qty: 40 });
let asked = null;
const host = (pick) => (job) => { asked = job; job.resolve(pick); };

await t("fewer than two candidates: no question asked, nothing added to the request", async () => {
  __setTripChoiceHost(host("A")); asked = null;
  assert.deepEqual(await resolveTripChoice(req, async () => []), {});
  assert.deepEqual(await resolveTripChoice(req, async () => [c("A")]), {});
  assert.equal(asked, null);
});
await t("two or more candidates: the person must pick; the pick is saved on the request", async () => {
  __setTripChoiceHost(host("B")); asked = null;
  assert.deepEqual(await resolveTripChoice(req, async () => [c("A"), c("B")]), { chosenTripId: "B" });
  assert.equal(asked.candidates.length, 2); assert.equal(asked.req.indentNo, 2403);
});
await t("'None of these' leaves it unattached and never auto-attached", async () => {
  __setTripChoiceHost(host("none"));
  assert.deepEqual(await resolveTripChoice(req, async () => [c("A"), c("B")]), { noAutoAttach: true, chosenTripId: "" });
});
await t("candidate lookup failing never blocks the confirmation", async () => {
  __setTripChoiceHost(host("A"));
  assert.deepEqual(await resolveTripChoice(req, async () => { throw new Error("offline"); }), {});
});
await t("no host mounted: confirmation is not blocked either", async () => {
  __setTripChoiceHost(null);
  assert.deepEqual(await resolveTripChoice(req, async () => [c("A"), c("B")]), {});
});
await t("a murum fill is never asked which cement trip it is for (and the lookup is not even made)", async () => {
  let asked = 0, looked = 0;
  __setTripChoiceHost(({ resolve }) => { asked++; resolve("A"); });
  const r = await resolveTripChoice({ ...req, material: "murum" }, async () => { looked++; return [c("A"), c("B")]; });
  assert.deepEqual(r, {}); assert.equal(asked, 0); assert.equal(looked, 0);
});
console.log(`\n${n} passed`);
