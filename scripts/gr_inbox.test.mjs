// Run: node scripts/gr_inbox.test.mjs — which GR files in the Drive "DD MM YYYY GR" folders still have no trip.
import test from "node:test"; import assert from "node:assert/strict";
import { parseGrFolder, diFromGrName, invoiceNoFromName, tripDiSet, buildInbox, invoiceCandidates, scannedDiProblem } from "../src/gr_inbox.js";
const f = (id, name, path) => ({ id, name, path, mimeType: "application/pdf", size: "4300" });

test("only 'DD MM YYYY GR' folders count; hand-made session folders do not", () => {
  assert.equal(parseGrFolder("22 12 2026 GR"), "2026-12-22");
  assert.equal(parseGrFolder(" 22/12/2026 gr "), "2026-12-22");
  assert.equal(parseGrFolder("22/12/2026 MORNING KODLA PLANT "), null);
  assert.equal(parseGrFolder("32 12 2026 GR"), null);
  assert.equal(parseGrFolder("31 02 2026 GR"), null);
});
test("DI number comes from the portal file name", () => {
  assert.equal(diFromGrName("LRGR_Receipt_9006124589.pdf"), "9006124589");
  assert.equal(diFromGrName("LRGR_Receipt_9006168904 (1).pdf"), "9006168904");
  assert.equal(diFromGrName("LRGR_Receipt_900612458.pdf"), null);
  assert.equal(diFromGrName("LRGR_Receipt_90061245891.pdf"), null);
  assert.equal(diFromGrName("1109125364.pdf"), null);
  assert.equal(invoiceNoFromName("1109125364.pdf"), "1109125364");
  assert.equal(invoiceNoFromName("1109117534 (1).pdf"), "1109117534");
  assert.equal(invoiceNoFromName("LRGR_Receipt_9006124589.pdf"), null);
});
test("a DI counts as done whether it is alone, joined with + or only in diLines", () => {
  const s = tripDiSet([{ diNo: "9006000001" }, { diNo: "9006124571 + 9006124589", diLines: [] }, { diNo: "", diLines: [{ diNo: "9006000003" }] }, { diNo: "9006000004", diLines: [{ diNo: "9006000005" }] }, {}]);
  for (const d of ["9006000001", "9006124571", "9006124589", "9006000003", "9006000004", "9006000005"]) assert.ok(s.has(d), d);
  assert.equal(s.size, 6);
});
test("pending = no trip and not already in this scan; newest date first, then plant, then DI", () => {
  const r = buildInbox([
    f("a", "LRGR_Receipt_9006000002.pdf", ["22 12 2026 GR", "line 1"]),
    f("b", "LRGR_Receipt_9006000001.pdf", ["22 12 2026 GR", "line 1"]),
    f("c", "LRGR_Receipt_9006000003.pdf", ["23 12 2026 GR", "line 2"]),
    f("d", "LRGR_Receipt_9006000004.pdf", ["22 12 2026 GR", "guntur"]),
    f("e", "LRGR_Receipt_9006000005.pdf", ["22 12 2026 GR", "line 1"]),
  ], { tripDis: new Set(["9006000004"]), queuedDis: new Set(["9006000005"]) });
  assert.deepEqual(r.groups.map(g => [g.date, g.plant, g.items.map(i => i.di)]), [["2026-12-23", "line 2", ["9006000003"]], ["2026-12-22", "line 1", ["9006000001", "9006000002"]]]);
  assert.equal(r.pending, 3); assert.equal(r.done, 1); assert.equal(r.queued, 1);
});
test("the same DI saved twice is listed once, and the copy inside a plant folder wins", () => {
  const r = buildInbox([
    f("loose", "LRGR_Receipt_9006170398.pdf", ["22 12 2026 GR"]),
    f("plant", "LRGR_Receipt_9006170398.pdf", ["22 12 2026 GR", "line 1"]),
    f("copy", "LRGR_Receipt_9006170398 (1).pdf", ["22 12 2026 GR", "line 1"]),
  ], {});
  assert.equal(r.pending, 1); assert.equal(r.groups[0].items[0].file.id, "plant"); assert.equal(r.groups[0].plant, "line 1");
});
test("a file that is not a GR or an invoice, and an empty GR, are reported — never dropped silently", () => {
  const r = buildInbox([
    f("x", "scan001.pdf", ["22 12 2026 GR", "line 1"]),
    { ...f("z", "LRGR_Receipt_9006000009.pdf", ["22 12 2026 GR", "line 1"]), size: "0" },
    f("ini", "desktop.ini", ["22 12 2026 GR"]),
    f("i", "1109125364.pdf", ["22 12 2026 GR", "line 1"]),
  ], {});
  assert.deepEqual(r.problems.map(p => p.name).sort(), ["LRGR_Receipt_9006000009.pdf", "scan001.pdf"]);
  assert.equal(r.pending, 0);
});
test("invoice candidates: same date folder, same plant first, one copy each, none already checked", () => {
  const files = [
    f("p2", "1109000002.pdf", ["22 12 2026 GR", "line 2"]), f("p1", "1109000001.pdf", ["22 12 2026 GR", "line 1"]),
    f("dup", "1109000001.pdf", ["22 12 2026 GR"]), f("other", "1109000003.pdf", ["23 12 2026 GR", "line 1"]),
    f("seen", "1109000004.pdf", ["22 12 2026 GR", "line 1"]), f("gr", "LRGR_Receipt_9006000001.pdf", ["22 12 2026 GR", "line 1"]),
  ];
  assert.deepEqual(invoiceCandidates(files, [{ date: "2026-12-22", plant: "line 1" }], new Set(["1109000004"])).map(x => x.id), ["p1", "p2"]);
  assert.deepEqual(invoiceCandidates(files, [], new Set()), []);
});
test("the DI the scan reads must equal the DI in the portal file name", () => {
  assert.equal(scannedDiProblem("9006124589", "9006124589"), "");
  assert.match(scannedDiProblem("9006124589", "9006124569"), /9006124589.*9006124569/);
  assert.match(scannedDiProblem("9006124589", ""), /9006124589/);
  assert.equal(scannedDiProblem("", "9006124569"), "");
});
test("each group counts the invoices filed beside its GRs, one per invoice number", () => {
  const r = buildInbox([
    f("a", "LRGR_Receipt_9006000001.pdf", ["22 12 2026 GR", "line 1"]), f("b", "LRGR_Receipt_9006000002.pdf", ["22 12 2026 GR", "line 2"]),
    f("i1", "1109000001.pdf", ["22 12 2026 GR", "line 1"]), f("i1loose", "1109000001.pdf", ["22 12 2026 GR"]), f("i1copy", "1109000001 (1).pdf", ["22 12 2026 GR", "line 1"]),
    f("i2", "1109000002.pdf", ["22 12 2026 GR", "line 1"]), f("i3", "1109000003.pdf", ["23 12 2026 GR", "line 1"]), { ...f("i4", "1109000004.pdf", ["22 12 2026 GR", "line 1"]), size: "0" },
  ], {});
  assert.deepEqual(r.groups.map(g => [g.plant, g.invoices]), [["line 1", 2], ["line 2", 0]]);
});
