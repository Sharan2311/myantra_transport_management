// Run: node scripts/proxy_drive_inbox.test.mjs — listing never stops at the first page, and the inbox walk returns every file.
import test from "node:test"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
const { listAll, grInboxFiles } = createRequire(import.meta.url)("../netlify/functions/proxy-drive.js")._test;
const FOLDER = "application/vnd.google-apps.folder";
// Fake Drive: rows {id,name,mimeType,parent}, `page` rows per answer.
const fake = (rows, page = 2) => { const calls = []; return { calls, files: { list: async (o) => {
  calls.push(o.q);
  const ids = [...o.q.matchAll(/'([^']+)' in parents/g)].map(m => m[1]);
  let hit = rows.filter(r => ids.includes(r.parent));
  if (/mimeType *= *'application\/vnd.google-apps.folder'/.test(o.q)) hit = hit.filter(r => r.mimeType === FOLDER);
  const at = +(o.pageToken || 0);
  return { data: { files: hit.slice(at, at + page).map(r => ({ ...r, parents: [r.parent] })), nextPageToken: at + page < hit.length ? String(at + page) : undefined } };
} } }; };
const dir = (id, name, parent) => ({ id, name, parent, mimeType: FOLDER }); const pdf = (id, name, parent) => ({ id, name, parent, mimeType: "application/pdf", size: "10" });

test("listAll follows every page", async () => {
  const d = fake(Array.from({ length: 7 }, (_, i) => pdf("f" + i, i + ".pdf", "root")), 3);
  assert.equal((await listAll(d, "'root' in parents", "files(id)")).length, 7); assert.equal(d.calls.length, 3);
});
test("inbox walk: GR date folders and their plant folders only, with the path of each file", async () => {
  const d = fake([
    dir("d22", "22 12 2026 GR", "root"), dir("hand", "22/12/2026 MORNING KODLA PLANT", "root"), dir("l1", "line 1", "d22"), dir("l2", "line 2", "d22"),
    pdf("a", "LRGR_Receipt_9006000001.pdf", "l1"), pdf("b", "1109000001.pdf", "l2"), pdf("c", "LRGR_Receipt_9006000002.pdf", "d22"), pdf("h", "LRGR_Receipt_9006000003.pdf", "hand"),
  ]);
  const out = await grInboxFiles(d, "root");
  assert.deepEqual(out.map(x => [x.id, x.path.join(" > ")]).sort(), [["a", "22 12 2026 GR > line 1"], ["b", "22 12 2026 GR > line 2"], ["c", "22 12 2026 GR"]]);
});
test("many date folders are read in groups and none is lost", async () => {
  const rows = []; for (let i = 0; i < 95; i++) { rows.push(dir("d" + i, "01 01 2027 GR", "root"), dir("p" + i, "line 1", "d" + i), pdf("f" + i, "x.pdf", "p" + i)); }
  assert.equal((await grInboxFiles(fake(rows, 10), "root")).length, 95);
});
test("a Drive error is passed on, never turned into an empty list", async () => {
  await assert.rejects(grInboxFiles({ files: { list: async () => { throw new Error("quota"); } } }, "root"), /quota/);
});
