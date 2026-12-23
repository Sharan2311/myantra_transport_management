// Run: node scripts/gr_inbox_flow.test.mjs — loading the inbox, finding party invoices, and the inbox screen.
import test from "node:test"; import assert from "node:assert/strict";
import { createRequire } from "node:module"; import { mkdirSync } from "node:fs"; import { join } from "node:path"; import { pathToFileURL } from "node:url";
import { loadInbox, findPartyInvoices, allInboxPages } from "../src/gr_inbox.js";
const gr = (di, path = ["22 12 2026 GR", "line 1"]) => ({ id: "g" + di, name: `LRGR_Receipt_${di}.pdf`, path, size: "4300" });
const inv = (no, path = ["22 12 2026 GR", "line 1"]) => ({ id: "i" + no, name: `${no}.pdf`, path, size: "200000" });

test("a GR whose trip this user cannot see is still 'done': the database is asked about every leftover DI", async () => {
  let asked;
  const r = await loadInbox({ listFiles: async () => [gr("9006000001"), gr("9006000002"), gr("9006000003")], trips: [{ diNo: "9006000001" }], findTripDis: async (d) => { asked = d; return new Set(["9006000002"]); } });
  assert.deepEqual(asked, ["9006000002", "9006000003"]);
  assert.equal(r.inbox.pending, 1); assert.equal(r.inbox.done, 2); assert.equal(r.files.length, 3);
});
test("if Drive or the database check fails, loading FAILS — it never shows a wrong or empty list", async () => {
  await assert.rejects(loadInbox({ listFiles: async () => { throw new Error("not shared"); }, trips: [], findTripDis: async () => new Set() }), /not shared/);
  await assert.rejects(loadInbox({ listFiles: async () => [gr("9006000001")], trips: [], findTripDis: async () => { throw new Error("db down"); } }), /db down/);
});
const item = (id, di, o = {}) => ({ id, status: "done", orderType: "party", file: { _gr: { di, date: "2026-12-22", plant: "line 1" } }, extracted: { diNo: di }, ...o });
const io = (map) => { const log = []; return { log, download: async (f) => ({ name: f.name }), scan: async (file) => { const no = file.name.replace(".pdf", ""); log.push(no); const v = map[no]; if (v instanceof Error) throw v; return { di: v, partyName: "P-" + v }; } }; };

test("party invoices are matched by DI and reading stops once every party DI has one", async () => {
  const x = io({ 1109000001: "9006000009", 1109000002: "9006000001", 1109000003: "9006000005" });
  const r = await findPartyInvoices({ items: [item("a", "9006000001"), item("b", "9006000002", { orderType: "godown" })], files: [inv("1109000001"), inv("1109000002"), inv("1109000003")], known: new Map(), ...x });
  assert.deepEqual(r.attach.map(a => [a.itemId, a.file.name, a.partyName]), [["a", "1109000002.pdf", "P-9006000001"]]);
  assert.deepEqual(x.log, ["1109000001", "1109000002"]); assert.deepEqual(r.missing, []);
});
test("an invoice already read is not read (paid for) again", async () => {
  const known = new Map(); const files = [inv("1109000001"), inv("1109000002")]; const x = io({ 1109000001: "9006000009", 1109000002: "9006000001" });
  await findPartyInvoices({ items: [item("a", "9006000001")], files, known, ...x });
  const y = io({}); const r = await findPartyInvoices({ items: [item("c", "9006000009")], files, known, ...y });
  assert.deepEqual(y.log, []); assert.equal(r.attach[0].itemId, "c"); assert.equal(r.attach[0].partyName, "P-9006000009");
});
test("not found and unreadable invoices are both reported; one bad file does not stop the rest", async () => {
  const x = io({ 1109000001: new Error("blurred"), 1109000002: "9006000001" });
  const r = await findPartyInvoices({ items: [item("a", "9006000001"), item("b", "9006000007")], files: [inv("1109000001"), inv("1109000002")], known: new Map(), ...x });
  assert.equal(r.attach.length, 1); assert.deepEqual(r.missing, ["9006000007"]); assert.deepEqual(r.failures, [{ name: "1109000001.pdf", error: "blurred" }]);
});
test("items that already have an invoice, or did not come from Drive, are left alone", async () => {
  const x = io({ 1109000001: "9006000001" });
  const r = await findPartyInvoices({ items: [item("a", "9006000001", { invoiceFile: {} }), item("b", "9006000002", { file: {} })], files: [inv("1109000001")], known: new Map(), ...x });
  assert.deepEqual(r, { attach: [], missing: [], failures: [] }); assert.deepEqual(x.log, []);
});

const require = createRequire(import.meta.url); const React = require("react"); const { renderToStaticMarkup } = require("react-dom/server");
const dir = join(process.cwd(), "node_modules", ".cache", "gi-test"); mkdirSync(dir, { recursive: true }); const out = join(dir, "v.mjs");
require("esbuild").buildSync({ entryPoints: ["src/GrInbox.jsx"], bundle: true, format: "esm", platform: "node", outfile: out, external: ["react"], jsx: "transform" });
const { GrInboxView } = await import(pathToFileURL(out).href);
const C = { card: "#fff", border: "#ddd", muted: "#888", text: "#111", orange: "#e80", green: "#0a0", red: "#c00", teal: "#0aa", blue: "#06c", bg: "#eee" };
const view = (p) => renderToStaticMarkup(React.createElement(GrInboxView, { C, selected: new Set(), onToggle() {}, onGroup() {}, onAdd() {}, onRefresh() {}, failures: [], ...p })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const inbox = { pending: 2, done: 5, queued: 1, problems: [], groups: [{ key: "k", date: "2026-12-22", plant: "line 1", items: [{ di: "9006000001", file: gr("9006000001") }, { di: "9006000002", file: gr("9006000002") }] }] };
test("screen: counts, date, plant, every DI, and the number being added", () => {
  const h = view({ inbox, selected: new Set(["9006000001"]) });
  for (const s of ["2 GRs without a trip", "5 already have a trip", "1 already in this scan", "22-12-2026", "line 1", "9006000001", "9006000002", "Add 1 GR"]) assert.ok(h.includes(s), "missing " + s + " in " + h);
});
test("screen: an error is shown and never looks like 'nothing pending'", () => {
  const h = view({ inbox: null, error: "This folder is not shared with the app." });
  assert.ok(h.includes("not shared")); assert.ok(!/every GR/i.test(h));
});
test("screen: nothing pending, odd files and failed downloads are all stated", () => {
  assert.ok(/Every GR in Drive has a trip/.test(view({ inbox: { ...inbox, pending: 0, queued: 0, groups: [] } })));
  assert.ok(!/Every GR in Drive has a trip/.test(view({ inbox: { ...inbox, pending: 0, queued: 3, groups: [] } })));
  const h = view({ inbox: { ...inbox, problems: [{ name: "scan001.pdf", path: ["22 12 2026 GR"], reason: "Not a GR" }] }, failures: [{ name: "x.pdf", error: "timeout" }] });
  assert.ok(h.includes("scan001.pdf") && h.includes("x.pdf") && h.includes("timeout"));
});
test("every page of the folder listing is read; one failed page fails the whole listing", async () => {
  const page = async (p) => ({ files: [gr("900600000" + p)], folders: 3, pages: 3 });
  const r = await allInboxPages(page); assert.equal(r.length, 3);
  await assert.rejects(allInboxPages(async (p) => { if (p === 2) throw new Error("timeout"); return page(p); }), /timeout/);
});
test("no 'DD MM YYYY GR' folder found is an ERROR, not 'nothing pending'", async () => {
  await assert.rejects(allInboxPages(async () => ({ files: [], folders: 0, pages: 0 })), /No folder named like/);
});
test("screen: folders that hold no GR at all are never shown as 'every GR has a trip'", () => {
  const h = view({ inbox: { pending: 0, done: 0, queued: 0, problems: [], groups: [] } });
  assert.ok(!/Every GR in Drive has a trip/.test(h)); assert.ok(/No GR files were found/.test(h));
});
test("screen: says that party invoices are picked automatically, only while there are GRs to add", () => {
  assert.ok(/Tick only the GRs/.test(view({ inbox })) && /invoices are picked from Drive automatically/.test(view({ inbox })));
  assert.ok(!/picked from Drive automatically/.test(view({ inbox: { ...inbox, pending: 0, queued: 0, groups: [] } })));
});
