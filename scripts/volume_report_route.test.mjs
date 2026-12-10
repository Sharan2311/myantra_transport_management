// Run: node scripts/volume_report_route.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shareRouteFor, loadPublicReport, rowsFromDb } from "../src/volume_report_route.js";
import { featureEnabled } from "../src/feature_gate.js";
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("ok -", name); };
const TOK = "a".repeat(64);

await t("route: /r/<token> is the public report; everything else is the app", () => {
  assert.equal(shareRouteFor("/r/" + TOK), TOK);
  assert.equal(shareRouteFor("/r/" + TOK + "/"), TOK);
  assert.equal(shareRouteFor("/"), null); assert.equal(shareRouteFor("/r/"), null);
  assert.equal(shareRouteFor("/r/short"), null); assert.equal(shareRouteFor("/reports/" + TOK), null);
  assert.equal(shareRouteFor("/r/" + TOK + "/x"), null);
});
await t("rows from database: snake_case to the report shape; zero-row sentinel has no month", () => {
  const r = rowsFromDb([{ month: "2026-04", cement_trips: 2, cement_tons: "50.5", cement_turnover: "1000", kodla_tons: "30", guntur_tons: "20.5", husk_trips: 0, husk_tons: "0", husk_turnover: "0", husk_since: null }]);
  assert.equal(r.months[0].cementTons, 50.5); assert.equal(r.months[0].gunturTons, 20.5); assert.equal(r.huskSince, null);
  assert.deepEqual(rowsFromDb([{ month: null, cement_trips: 0, cement_tons: 0, cement_turnover: 0, kodla_tons: 0, guntur_tons: 0, husk_trips: 0, husk_tons: 0, husk_turnover: 0, husk_since: null }]).months, []);
});
await t("load: unknown / turned-off token (no rows) says the link is not valid, shows nothing", async () => {
  const r = await loadPublicReport({ token: TOK, fy: 2027, today: "2026-12-09", rpc: async () => ({ data: [], error: null }) });
  assert.equal(r.ok, false); assert.equal(r.kind, "invalid"); assert.ok(r.error);
});
await t("load: a database error is reported, never swallowed", async () => {
  const r = await loadPublicReport({ token: TOK, fy: 2027, today: "2026-12-09", rpc: async () => ({ data: null, error: { message: "boom" } }) });
  assert.equal(r.ok, false); assert.equal(r.kind, "failed"); assert.match(r.error, /boom/);
  const r2 = await loadPublicReport({ token: TOK, fy: 2027, today: "2026-12-09", rpc: async () => { throw new Error("offline"); } });
  assert.equal(r2.ok, false); assert.match(r2.error, /offline/);
});
await t("load: good rows build the report", async () => {
  const r = await loadPublicReport({ token: TOK, fy: 2027, today: "2026-12-09", rpc: async (fn, args) => {
    assert.equal(fn, "mye_volume_report"); assert.deepEqual(args, { p_token: TOK, p_fy: 2027 });
    return { data: [{ month: "2026-04", cement_trips: 2, cement_tons: 50, cement_turnover: 55000, kodla_tons: 30, guntur_tons: 20, husk_trips: 0, husk_tons: 0, husk_turnover: 0, husk_since: null }], error: null };
  } });
  assert.equal(r.ok, true); assert.equal(r.report.totals.combinedTons, 50);
});
await t("main.jsx decides the route before the app is loaded (app is lazy, public page does not import it)", () => {
  const m = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
  assert.match(m, /shareRouteFor/); assert.match(m, /lazy\(\s*\(\)\s*=>\s*import\(["']\.\/App\.jsx["']\)/);
  assert.ok(!/^import App from/m.test(m), "App must not be statically imported");
  const p = readFileSync(new URL("../src/PublicVolumeReport.jsx", import.meta.url), "utf8");
  assert.ok(!/App\.jsx|db\.js|supabase\.js/.test(p), "public page must not load the app's data layer");
});
await t("feature gate: hidden without an enabled row; shown with one; plan fallback never includes it", () => {
  const plans = { basic: new Set(["x"]), pro: new Set(["x"]), enterprise: new Set(["x"]) };
  assert.equal(featureEnabled({ pdf_reports: true }, "pro", plans, "volume_report"), false);
  assert.equal(featureEnabled({ pdf_reports: true, volume_report: false }, "pro", plans, "volume_report"), false);
  assert.equal(featureEnabled({ volume_report: true }, "pro", plans, "volume_report"), true);
  assert.equal(featureEnabled({}, "enterprise", plans, "volume_report"), false);   // empty map -> plan defaults, none include it
  assert.equal(featureEnabled({}, "pro", plans, undefined), true);                 // no feature = always on
});
console.log(`\n${n} passed`);
