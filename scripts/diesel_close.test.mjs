// Run: node scripts/diesel_close.test.mjs — owner closes a confirmed, unattached request: no trip, no loan, still counted for the pump.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { canCloseNoLoan, closeWithoutLoan, isClosedNoLoan, canAddToLoan, unattachedConfirmed } from "../src/diesel_loan.js";
import { decideAttach } from "../src/diesel_autoattach.js";
const require = createRequire(import.meta.url);
const { buildSync } = require("esbuild"); const React = require("react"); const { renderToStaticMarkup } = require("react-dom/server");
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("ok -", name); };
const R = { id: "a", indentNo: 2315, truckNo: "KA32AC2217", status: "confirmed", amount: 13000, remark: "Loaded in kori", lrNo: "", tripId: null, loanAdded: false };
const A = { by: "Sharan", at: "2026-12-13T09:00:00Z" };

await t("can close: confirmed, no LR/trip, not loaned, has a remark", () => assert.equal(canCloseNoLoan(R), ""));
await t("cannot close without a remark", () => { assert.ok(canCloseNoLoan({ ...R, remark: "" })); assert.ok(canCloseNoLoan({ ...R, remark: "   " })); });
await t("cannot close: not confirmed / attached / loaned / already closed / missing", () => {
  assert.ok(canCloseNoLoan({ ...R, status: "open" })); assert.ok(canCloseNoLoan({ ...R, lrNo: "SK1" }));
  assert.ok(canCloseNoLoan({ ...R, tripId: "t1" })); assert.ok(canCloseNoLoan({ ...R, loanAdded: true, loanAddedAmount: 5 }));
  assert.ok(canCloseNoLoan(closeWithoutLoan(R, A))); assert.ok(canCloseNoLoan(null));
});
await t("closing keeps status confirmed and the amounts, marks who/when, adds a note after the remark, no loan amount", () => {
  const c = closeWithoutLoan(R, A);
  assert.equal(c.status, "confirmed"); assert.equal(c.amount, 13000); assert.equal(c.loanAddedAmount, 0);
  assert.equal(c.loanAdded, true); assert.equal(c.loanAddedBy, "Sharan"); assert.equal(c.loanAddedAt, A.at);
  assert.ok(c.remark.startsWith("Loaded in kori | ") && c.remark.includes("no trip, no loan"));
  assert.equal(isClosedNoLoan(c), true); assert.equal(isClosedNoLoan(R), false);
  assert.equal(isClosedNoLoan({ ...R, loanAdded: true, loanAddedAmount: 13000 }), false);
});
await t("closing twice does not repeat the note", () => {
  const c = closeWithoutLoan(R, A); assert.equal(closeWithoutLoan(c, A).remark, c.remark);
});
await t("a closed request can no longer be added to a loan or auto-attached", () => {
  const c = closeWithoutLoan(R, A);
  assert.ok(canAddToLoan(c));
  assert.equal(decideAttach(c, { trips: [], driverPays: [], paymentRequests: [] }).action, "skip");
});
await t("a closed request is not counted as recovered by a loan; list marks it", () => {
  const l = unattachedConfirmed([closeWithoutLoan(R, A)]);
  assert.equal(l.length, 1); assert.equal(l[0].closed, true);
});

const dir = join(process.cwd(), "node_modules", ".cache", "dc-test"); mkdirSync(dir, { recursive: true });
const out = join(dir, "card_close.mjs");
buildSync({ entryPoints: ["src/DieselReqCard.jsx"], bundle: true, format: "esm", platform: "node", outfile: out, external: ["react"], loader: { ".js": "jsx" }, jsx: "transform", jsxFactory: "React.createElement" });
const { DieselReqCard, DieselOwnerTools } = await import(pathToFileURL(out).href);
const C = { card: "#fff", border: "#ddd", muted: "#888", text: "#111", orange: "#e80", green: "#0a0", red: "#c00", teal: "#0aa", blue: "#06c", purple: "#80c", bg: "#eee" };
const deps = { C, fmt: (x) => "₹" + x, receiptLabel: (x) => x, hasBill: () => true, pumpOwedAmount: (r) => r.amount };
await t("card of a closed request says closed, no trip, no loan - not 'added to the vehicle loan'", () => {
  const h = renderToStaticMarkup(React.createElement(DieselReqCard, { r: closeWithoutLoan(R, A), pump: { name: "P" }, ...deps }));
  assert.ok(h.includes("Closed") && h.includes("Sharan") && h.includes("no loan"));
  assert.ok(!h.includes("was added to the vehicle loan") && !h.includes("not attached to any LR"));
});
await t("owner tools: Close button only when canClose, and it calls onClose", () => {
  let called = 0;
  const mk = (canClose) => DieselOwnerTools({ r: R, C, fmt: deps.fmt, pumpOwedAmount: deps.pumpOwedAmount, canLoan: true, canClose, draft: undefined, setDraft() {}, onSaveRemark() {}, onAddLoan() {}, onClose: () => called++ });
  assert.ok(!renderToStaticMarkup(mk(false)).includes("Close"));
  const el = mk(true); const h = renderToStaticMarkup(el);
  assert.ok(h.includes("Close") && h.includes("no trip, no loan"));
  const btn = React.Children.toArray(el.props.children).flat().find((c) => c && c.props && typeof c.props.children === "string" && c.props.children.includes("Close"));
  btn.props.onClick(); assert.equal(called, 1);
});
console.log(n + " tests passed");
