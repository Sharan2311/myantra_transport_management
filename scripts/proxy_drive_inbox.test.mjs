// Run: node scripts/proxy_drive_inbox.test.mjs — listing never stops at the first page, and the inbox walk returns every file.
import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
const { listAll, grInboxFiles } = createRequire(import.meta.url)("../netlify/functions/proxy-drive.js")._test;
const FOLDER = "application/vnd.google-apps.folder";
// Fake Drive that behaves like the live one did on 23 Dec 2026 for a folder opened through its link: only a plain
// "one folder in parents" query answers; combined or type-filtered queries come back EMPTY, and `parents` is not returned.
const fake = (rows, page = 2) => { const calls = []; let live = 0; const d = { calls, peak: 0, files: { list: async (o) => {
  calls.push(o.q); live++; d.peak = Math.max(d.peak, live); await new Promise((r) => setTimeout(r, 1)); live--;
  const m = /^'([^']+)' in parents and trashed=false$/.exec(o.q);
  const hit = m ? rows.filter(r => r.parent === m[1]) : [];
  const at = +(o.pageToken || 0);
  return { data: { files: hit.slice(at, at + page).map(({ parent, ...r }) => r), nextPageToken: at + page < hit.length ? String(at + page) : undefined } };
} } }; return d; };
const dir = (id, name, parent) => ({ id, name, parent, mimeType: FOLDER }); const pdf = (id, name, parent) => ({ id, name, parent, mimeType: "application/pdf", size: "10" });

test("listAll follows every page", async () => {
  const d = fake(Array.from({ length: 7 }, (_, i) => pdf("f" + i, i + ".pdf", "root")), 3);
  assert.equal((await listAll(d, "'root' in parents and trashed=false", "files(id)")).length, 7); assert.equal(d.calls.length, 3);
});
test("inbox walk: GR date folders and their plant folders only, with the path of each file", async () => {
  const d = fake([
    dir("d22", "22 12 2026 GR", "root"), dir("hand", "22/12/2026 MORNING KODLA PLANT", "root"), dir("l1", "line 1", "d22"), dir("l2", "line 2", "d22"),
    pdf("a", "LRGR_Receipt_9006000001.pdf", "l1"), pdf("b", "1109000001.pdf", "l2"), pdf("c", "LRGR_Receipt_9006000002.pdf", "d22"), pdf("h", "LRGR_Receipt_9006000003.pdf", "hand"),
  ]);
  const out = await grInboxFiles(d, "root");
  assert.equal(out.folders, 1); assert.equal(out.pages, 1);
  assert.deepEqual(out.files.map(x => [x.id, x.path.join(" > ")]).sort(), [["a", "22 12 2026 GR > line 1"], ["b", "22 12 2026 GR > line 2"], ["c", "22 12 2026 GR"]]);
});
test("many date folders come in pages; together the pages hold every file once, and Drive is not flooded", async () => {
  const rows = []; for (let i = 0; i < 95; i++) rows.push(dir("d" + i, `${1 + (i % 28)} ${1 + Math.floor(i / 28)} 2027 GR`, "root"), dir("p" + i, "line 1", "d" + i), pdf("f" + i, "x.pdf", "p" + i));
  const d = fake(rows, 10); const first = await grInboxFiles(d, "root", 0); assert.ok(first.pages > 1);
  const ids = []; for (let p = 0; p < first.pages; p++) ids.push(...(await grInboxFiles(d, "root", p)).files.map(f => f.id));
  assert.equal(ids.length, 95); assert.equal(new Set(ids).size, 95); assert.ok(d.peak <= 10, "peak " + d.peak);
});
test("a Drive error is passed on, never turned into an empty list", async () => {
  await assert.rejects(grInboxFiles({ files: { list: async () => { throw new Error("quota"); } } }, "root"), /quota/);
});
