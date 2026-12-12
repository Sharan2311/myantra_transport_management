// Run: node scripts/diesel_trip_picker.test.mjs — the trip chooser shown when a diesel request fits more than one trip.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const require = createRequire(import.meta.url);
const { buildSync } = require("esbuild");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok -", name); };
const dir = join(process.cwd(), "node_modules", ".cache", "dtp-test"); mkdirSync(dir, { recursive: true });
const out = join(dir, "picker.mjs");
buildSync({ entryPoints: ["src/DieselTripPicker.jsx"], bundle: true, format: "esm", platform: "node", outfile: out, external: ["react"], loader: { ".js": "jsx" }, jsx: "transform", jsxFactory: "React.createElement" });
const { DieselTripPicker } = await import(pathToFileURL(out).href);
const C = { card: "#fff", border: "#ddd", muted: "#888", text: "#111", orange: "#e80", green: "#0a0", red: "#c00", teal: "#0aa", blue: "#06c", bg: "#eee" };
const cands = [{ id: "A", lrNo: "SKLC4815", date: "2026-12-11", diNo: "9006073537 + 9006073536", qty: 40, net: 7200 }, { id: "B", lrNo: "SKLC4700", date: "2026-12-02", diNo: "9005990001", qty: 35, net: -1500 }];
const render = (extra = {}) => renderToStaticMarkup(React.createElement(DieselTripPicker, { C, candidates: cands, onPick() {}, onNone() {}, ...extra }));

t("lists every candidate with LR, date, DI and tonnes", () => {
  const h = render();
  for (const s of ["SKLC4815", "2026-12-11", "9006073537 + 9006073536", "40 MT", "SKLC4700", "2026-12-02", "35 MT"]) assert.ok(h.includes(s), s);
});
t("one button per trip plus 'None of these'", () => {
  const h = render();
  assert.equal((h.match(/<button/g) || []).length, 3);
  assert.ok(h.includes("None of these"));
});
t("money is shown only when showNet is set (never on the pump phone)", () => {
  assert.ok(!render().includes("₹"));
  const h = render({ showNet: true });
  assert.ok(h.includes("₹7,200") && h.includes("-₹1,500") && h.includes("go negative"));
});
t("says a choice is required", () => assert.ok(render().includes("Choose the trip")));
t("no candidates still offers None of these", () => {
  const h = render({ candidates: [] });
  assert.equal((h.match(/<button/g) || []).length, 1);
});
console.log(`\n${n} passed`);
