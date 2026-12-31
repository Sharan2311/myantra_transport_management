// Run: node scripts/diesel_card.test.mjs — one diesel request card, same facts in every sub-tab.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const require = createRequire(import.meta.url);
const { buildSync } = require("esbuild");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("ok -", name); };
const dir = join(process.cwd(), "node_modules", ".cache", "dc-test"); mkdirSync(dir, { recursive: true });
const out = join(dir, "card.mjs");
buildSync({ entryPoints: ["src/DieselReqCard.jsx"], bundle: true, format: "esm", platform: "node", outfile: out, external: ["react"], loader: { ".js": "jsx" }, jsx: "transform", jsxFactory: "React.createElement" });
const { DieselReqCard, DieselOwnerTools } = await import(pathToFileURL(out).href);
const C = { card: "#fff", border: "#ddd", muted: "#888", text: "#111", orange: "#e80", green: "#0a0", red: "#c00", teal: "#0aa", blue: "#06c", purple: "#80c", bg: "#eee" };
const fmt = (x) => "₹" + Number(x || 0).toLocaleString("en-IN");
const deps = { C, fmt, receiptLabel: (no) => `R-${no}`, hasBill: (r) => !!r.receiptNo, pumpOwedAmount: (r) => (r.dieselAmount ?? r.amount) + (r.cashAmount || 0) };
const pump = { id: "p1", name: "SLV Gurmitkal" };
const base = { id: "a", indentNo: 2409, truckNo: "KA32AB1234", date: "2026-12-10", pumpId: "p1", status: "attached", lrNo: "SKLC4758", amount: 12000, dieselAmount: 10000, cashAmount: 2000, receiptNo: "55", requestedBy: "Ravi", createdAt: "10/12/26, 9:00 am", remark: "driver confirmed by phone", confirmedBy: "Pump man" };
const render = (r, extra = {}) => renderToStaticMarkup(React.createElement(DieselReqCard, { r, pump, ...deps, ...extra }));

await t("attached request shows indent, truck, pump, date, LR, bill, by, diesel, cash, total, remark", () => {
  const h = render(base);
  for (const s of ["#2409", "KA32AB1234", "SLV Gurmitkal", "2026-12-10", "LR SKLC4758", "R-55", "Ravi", "10/12/26, 9:00 am", "₹10,000", "₹2,000", "₹12,000", "driver confirmed by phone", "Pump man"]) assert.ok(h.includes(s), "missing " + s);
});
await t("the same card text appears whichever tab draws it (no tab prop changes the facts)", () => {
  const strip = (h) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.equal(strip(render(base, { tab: "days" })), strip(render(base, { tab: "verify" })));
});
await t("no tick button is drawn on the card", () => {
  const h = render({ ...base, ownerVerified: true });
  assert.ok(!h.includes("Tap when you have checked") && !h.includes("Mark Checked") && !h.includes("<button"));
});
await t("confirmed with no LR and not loaned: red 'not attached' warning; loaned: green recovered note", () => {
  const c = { ...base, status: "confirmed", lrNo: "" };
  assert.ok(render(c).includes("not attached to any LR"));
  const l = render({ ...c, loanAdded: true, loanAddedAmount: 12000, loanAddedBy: "Sharan" });
  assert.ok(l.includes("added to the vehicle loan") && l.includes("Sharan") && l.includes("₹12,000") && !l.includes("not attached to any LR"));
});
await t("no LR shows 'No LR attached' badge", () => assert.ok(render({ ...base, lrNo: "", tripId: "", status: "confirmed" }).includes("No LR Attached")));
await t("open request: status OPEN, no bill flag, PIN only when showPin", () => {
  const o = { ...base, status: "open", lrNo: "", receiptNo: "", pin: "4821" };
  assert.ok(render(o).includes("OPEN") && render(o).includes("No bill") && !render(o).includes("4821"));
  assert.ok(render(o, { showPin: true }).includes("4821"));
});
await t("amount changes at pump confirmation, mismatch and checked-by are shown", () => {
  const h = render({ ...base, originalDieselAmount: 9000, vehicleMismatch: true, ownerVerified: true, ownerVerifiedBy: "Sharan", amountNote: "pump corrected" });
  assert.ok(h.includes("₹9,000") && h.includes("Had Mismatch") && h.includes("Checked by Sharan") && h.includes("pump corrected"));
});
await t("reconciled status and attached-without-confirmation note", () => {
  assert.ok(render({ ...base, status: "reconciled" }).includes("Reconciled via pump statement"));
  assert.ok(render({ ...base, confirmedAmount: undefined, status: "attached", confirmedBy: "" }).includes("Attached without pump confirmation"));
});
await t("children (tab actions) render inside the card", () => assert.ok(render(base, { children: React.createElement("i", null, "ACTIONS-HERE") }).includes("ACTIONS-HERE")));

const tools = (r, extra = {}) => renderToStaticMarkup(React.createElement(DieselOwnerTools, { r, C, fmt, pumpOwedAmount: deps.pumpOwedAmount, canLoan: true, draft: undefined, setDraft() {}, onSaveRemark() {}, onAddLoan() {}, ...extra }));
await t("owner tools: confirmed & unattached request has Add-to-Vehicle-Loan and remark box", () => {
  const h = tools({ ...base, status: "confirmed", lrNo: "", remark: "" });
  assert.ok(h.includes("Add ₹12,000 to Vehicle Loan") && h.includes("Add a remark"));
});
await t("owner tools: no loan button once attached/loaned (canLoan false); Save only when remark edited", () => {
  const h = tools(base, { canLoan: false });
  assert.ok(!h.includes("Vehicle Loan") && !h.includes("Save"));
  const d = tools(base, { canLoan: false, draft: "new text" });
  assert.ok(d.includes("Save") && d.includes("new text"));
});
await t("full tank: pending shows FULL TANK (not ₹0) and no total; once confirmed shows the real amount", () => {
  const pend = { ...base, status: "open", lrNo: "", receiptNo: "", fullTank: true, amount: 0, dieselAmount: 0, cashAmount: 0 };
  const h = render(pend);
  assert.ok(h.includes("FULL TANK") && h.includes("amount pending") && !h.includes(">Total<"));
  const done = render({ ...pend, status: "confirmed", confirmedAmount: 4200, dieselAmount: 4200, amount: 4200 });
  assert.ok(done.includes("₹4,200") && done.includes("(FULL TANK)") && !done.includes("amount pending"));
  assert.ok(!render(base).includes("FULL TANK"));   // a normal request is unchanged
});
await t("murum fill: shows a Murum badge, and never the cement 'not attached to any LR' warning", () => {
  const m = render({ ...base, status: "confirmed", lrNo: "", tripId: null, material: "murum", confirmedAmount: 5000 });
  assert.ok(m.includes("Murum"), "badge");
  assert.ok(!m.includes("not attached to any LR"), "no cement warning");
  const c = render({ ...base, status: "confirmed", lrNo: "", tripId: null, confirmedAmount: 5000 });
  assert.ok(c.includes("not attached to any LR"), "cement unchanged");
  assert.ok(!c.includes("Murum"));
});
console.log(`\n${n} passed`);
