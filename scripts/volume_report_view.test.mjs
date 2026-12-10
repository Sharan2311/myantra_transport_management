// Run: node scripts/volume_report_view.test.mjs   — renders the report page with no session, no app, no database.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const require = createRequire(import.meta.url);
const { buildSync } = require("esbuild");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
import { aggregateMonths, buildReport, fyBounds, formatIN } from "../src/volume_report_logic.js";
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("ok -", name); };
const dir = join(process.cwd(), "node_modules", ".cache", "vr-test"); mkdirSync(dir, { recursive: true });
const out = join(dir, "view.mjs");
buildSync({ entryPoints: ["src/VolumeReportView.jsx"], bundle: true, format: "esm", platform: "node", outfile: out, external: ["react"], loader: { ".js": "jsx" }, jsx: "transform", jsxFactory: "React.createElement" });
const { default: View } = await import(pathToFileURL(out).href);
const trips = [{ date: "2026-04-02", qty: 30, frRate: 1000, client: "Kodla" }, { date: "2026-12-01", qty: 10, frRate: 1000, client: "Guntur" }];
const rep = buildReport(aggregateMonths(trips, [{ entryDate: "2026-12-02", tons: 5, companyAmount: 3000 }], fyBounds(2027), "2026-12-09"), { fy: 2027, today: "2026-12-09" });

await t("renders with no session: company, four figures, FY to date row, partial month star, notes", () => {
  const h = renderToStaticMarkup(React.createElement(View, { report: rep, company: "M Yantra Enterprises", address: "Kodla" }));
  assert.ok(h.includes("M Yantra Enterprises") && h.includes("Kodla"));
  assert.ok(h.includes(formatIN(rep.totals.combinedTons, 2)) && h.includes("FY to date") && h.includes("Dec 2026*"));
  assert.ok(h.includes("Rs. ") && h.includes("lakh") && h.includes("crore") && h.includes("#c8371e") && h.includes("#3d4f5c") && h.includes("#b8860b"));
  assert.ok(h.includes("Best full month") && h.includes("Part month"));
});
await t("empty year renders a plain message, not a crash", () => {
  const e = buildReport(aggregateMonths([], [], fyBounds(2027), "2026-12-09"), { fy: 2027, today: "2026-12-09" });
  assert.ok(renderToStaticMarkup(React.createElement(View, { report: e, company: "X", address: "" })).includes("No trips recorded"));
});
console.log(`\n${n} passed`);
