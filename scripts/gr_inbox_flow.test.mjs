// Run: node scripts/gr_inbox_flow.test.mjs — loading the inbox, finding party invoices, and the inbox screen.
import test from "node:test"; import assert from "node:assert/strict";
import { createRequire } from "node:module"; import { mkdirSync } from "node:fs"; import { join } from "node:path"; import { pathToFileURL } from "node:url";
import { loadInbox, findPartyInvoices, allInboxPages, withTimeout, loadKnownInvoices, saveKnownInvoices } from "../src/gr_inbox.js";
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

test("party invoices are matched by DI; reading stops once every party DI has one (at most 2 extra already under way)", async () => {
  const x = io({ 1109000001: "9006000009", 1109000002: "9006000001", 1109000003: "9006000005", 1109000004: "9006000006", 1109000005: "9006000007", 1109000006: "9006000008", 1109000007: "9006000004" });
  const r = await findPartyInvoices({ items: [item("a", "9006000001"), item("b", "9006000002", { orderType: "godown" })], files: [1, 2, 3, 4, 5, 6, 7].map((n) => inv("110900000" + n)), known: new Map(), ...x });
  assert.deepEqual(r.attach.map(a => [a.itemId, a.file.name, a.partyName]), [["a", "1109000002.pdf", "P-9006000001"]]);
  assert.ok(x.log.length <= 4, "read " + x.log.length); assert.deepEqual(r.missing, []);
});
test("each invoice is handed over the moment it is read — a slow or endless one cannot hold back the others", async () => {
  const got = []; let release; const slow = new Promise((r) => { release = r; });
  const run = findPartyInvoices({ items: [item("a", "9006000001"), item("b", "9006000002"), item("c", "9006000003")], files: [inv("1109000001"), inv("1109000002"), inv("1109000003")], known: new Map(),
    download: async (f) => ({ name: f.name }), scan: async (f) => { if (f.name.startsWith("1109000001")) await slow; return { di: "900600000" + f.name[9], partyName: "" }; }, onAttach: (a) => got.push(a.itemId) });
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(got.sort(), ["b", "c"]);
  release(); await run; assert.deepEqual(got.sort(), ["a", "b", "c"]);
});
test("the same DI on two invoices read together is attached once", async () => {
  const got = []; const x = io({ 1109000001: "9006000001", 1109000002: "9006000001" });
  await findPartyInvoices({ items: [item("a", "9006000001"), item("z", "9006000099")], files: [inv("1109000001"), inv("1109000002")], known: new Map(), ...x, onAttach: (a) => got.push(a.file.name) });
  assert.equal(got.length, 1);
});
test("a call that never answers becomes a named error", async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 20, "Reading the invoice"), /Reading the invoice.*no answer/);
  assert.equal(await withTimeout(Promise.resolve(5), 20, "x"), 5);
});
test("invoices already read are remembered after the screen is closed; broken or blocked storage is harmless", () => {
  const box = {}; const st = { getItem: (k) => box[k] ?? null, setItem: (k, v) => { box[k] = v; } };
  saveKnownInvoices(st, new Map([["1109000001", { di: "9006000001", partyName: "P" }]]));
  assert.deepEqual([...loadKnownInvoices(st)], [["1109000001", { di: "9006000001", partyName: "P" }]]);
  const bad = { getItem: () => "{oops", setItem: () => { throw new Error("full"); } };
  assert.equal(loadKnownInvoices(bad).size, 0); saveKnownInvoices(bad, new Map([["1", { di: "2" }]])); assert.equal(loadKnownInvoices(null).size, 0);
});
test("a remembered DI that matches no GR in Drive is not trusted: that invoice is read again", async () => {
  const known = new Map([["1109000001", { di: "9006000777", partyName: "" }]]); const x = io({ 1109000001: "9006000001" });
  const r = await findPartyInvoices({ items: [item("a", "9006000001")], files: [gr("9006000001"), inv("1109000001")], known, ...x });
  assert.deepEqual(x.log, ["1109000001"]); assert.equal(r.attach.length, 1);
});
test("an invoice already read is not read (paid for) again", async () => {
  const known = new Map(); const files = [gr("9006000001"), gr("9006000009"), inv("1109000001"), inv("1109000002")]; const x = io({ 1109000001: "9006000009", 1109000002: "9006000001" });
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
  assert.ok(/Tick only the GRs/.test(view({ inbox })) && /they are picked from Drive automatically/.test(view({ inbox })));
  assert.ok(!/picked from Drive automatically/.test(view({ inbox: { ...inbox, pending: 0, queued: 0, groups: [] } })));
});
test("screen: shows how many invoices are in the folder, and says when there are none", () => {
  const g = (invoices) => view({ inbox: { ...inbox, groups: [{ ...inbox.groups[0], invoices }] } });
  assert.ok(/2 GRs · 14 invoices, attached automatically/.test(g(14)), g(14)); assert.ok(/2 GRs · 1 invoice, attached automatically/.test(g(1)));
  assert.ok(/2 GRs · no invoices in this folder/.test(g(0)));
});
