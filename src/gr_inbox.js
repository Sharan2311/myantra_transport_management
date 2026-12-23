import { runPool } from "./drive_multi.js";
// "Unprocessed GRs from Drive": which GR files in the "DD MM YYYY GR" folders still have no trip.
// Pure functions, unit-tested (scripts/gr_inbox.test.mjs).
// Rules:
//  - Only folders named like "22 12 2026 GR" are read. The hand-made session folders were processed by hand.
//  - The DI in the portal's file name (LRGR_Receipt_<DI>.pdf) is the key. A GR is processed when a trip has that DI,
//    so nothing has to be marked by hand: deleting the trip brings its GR back.
//  - Anything that cannot be understood is reported, never dropped silently.

export function parseGrFolder(name) {
  const m = /^\s*(\d{1,2})[\s/.-]+(\d{1,2})[\s/.-]+(\d{4})\s+GR\s*$/i.exec(String(name || ""));
  if (!m) return null;
  const [d, mo, y] = [+m[1], +m[2], +m[3]];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export const diFromGrName = (name) => /^LRGR_Receipt_(9\d{9})(?: ?\(\d+\))?\.pdf$/i.exec(String(name || "").trim())?.[1] || null;
export const invoiceNoFromName = (name) => /^(\d{10})(?: ?\(\d+\))?\.pdf$/i.exec(String(name || "").trim())?.[1] || null;

export function tripDiSet(trips) {
  const out = new Set();
  const add = (v) => String(v || "").split("+").forEach((s) => { const d = s.trim(); if (d) out.add(d); });
  (trips || []).forEach((t) => { add(t.diNo); (t.diLines || []).forEach((l) => add(l?.diNo)); });
  return out;
}

const place = (f) => ({ date: parseGrFolder(f.path?.[0]), plant: String(f.path?.[1] || "").trim() });
const isCopy = (name) => /\(\d+\)\.pdf$/i.test(name);
// Best copy first: inside a plant folder, then the one without "(1)".
const rank = (f) => (place(f).plant ? 0 : 2) + (isCopy(f.name) ? 1 : 0);

export function buildInbox(files, { tripDis = new Set(), queuedDis = new Set() } = {}) {
  const best = new Map(), bestInv = new Map(), problems = [];
  for (const f of files || []) {
    const { date } = place(f);
    if (!date || /^desktop\.ini$/i.test(f.name)) continue;
    const no = invoiceNoFromName(f.name);
    if (no) { if (+f.size > 0 && (!bestInv.has(no) || rank(f) < rank(bestInv.get(no)))) bestInv.set(no, f); continue; }
    const di = diFromGrName(f.name);
    if (!di) { problems.push({ name: f.name, path: f.path, reason: "Not a GR or invoice file name from the portal" }); continue; }
    if (!(+f.size > 0)) { problems.push({ name: f.name, path: f.path, reason: "The file is empty" }); continue; }
    const cur = best.get(di);
    if (!cur || rank(f) < rank(cur)) best.set(di, f);
  }
  let done = 0, queued = 0;
  const groups = new Map();
  for (const [di, file] of best) {
    if (tripDis.has(di)) { done++; continue; }
    if (queuedDis.has(di)) { queued++; continue; }
    const { date, plant } = place(file), key = `${date}|${plant}`;
    if (!groups.has(key)) groups.set(key, { key, date, plant, items: [] });
    groups.get(key).items.push({ di, file });
  }
  const invCount = new Map();
  for (const f of bestInv.values()) { const p = place(f), k = `${p.date}|${p.plant}`; invCount.set(k, (invCount.get(k) || 0) + 1); }
  groups.forEach((g) => { g.invoices = invCount.get(g.key) || 0; });
  const list = [...groups.values()].sort((a, b) => b.date.localeCompare(a.date) || a.plant.localeCompare(b.plant));
  list.forEach((g) => g.items.sort((a, b) => a.di.localeCompare(b.di)));
  return { groups: list, pending: list.reduce((s, g) => s + g.items.length, 0), done, queued, problems };
}

// Invoice files worth reading for party GRs taken from these places ([{date, plant}]). An invoice's file name does not
// contain its DI, so each has to be read; the skill files it beside its GR, so only the same date is searched, same plant first.
export function invoiceCandidates(files, places, checkedNos = new Set()) {
  const dates = new Set((places || []).map((p) => p.date)), exact = new Set((places || []).map((p) => `${p.date}|${p.plant}`));
  const best = new Map();
  for (const f of files || []) {
    const no = invoiceNoFromName(f.name), p = place(f);
    if (!no || !p.date || !dates.has(p.date) || checkedNos.has(no) || !(+(f.size ?? 1) > 0)) continue;
    const cur = best.get(no);
    if (!cur || rank(f) < rank(cur)) best.set(no, f);
  }
  const far = (f) => { const p = place(f); return exact.has(`${p.date}|${p.plant}`) ? 0 : 1; };
  return [...best.values()].sort((a, b) => far(a) - far(b) || a.name.localeCompare(b.name));
}

// "" = fine. The portal named the file with the DI, so a different DI from the scan means the scan misread it.
export function scannedDiProblem(fileDi, scannedDi) {
  if (!fileDi || fileDi === scannedDi) return "";
  return `The file is DI ${fileDi} but the scan read ${scannedDi || "no DI"}. Not added — remove it here and add it again from Drive.`;
}

// Lists the inbox. A user only holds the trips his role may see, so every DI that looks unprocessed is also checked in the
// database. Any failure is thrown: a wrong or empty list would look like "nothing to do".
export async function loadInbox({ listFiles, findTripDis, trips }) {
  const files = await listFiles();
  const local = tripDiSet(trips);
  const left = buildInbox(files, { tripDis: local }).groups.flatMap((g) => g.items.map((i) => i.di)).sort();
  const dbDone = left.length ? await findTripDis(left) : new Set();
  return { files, dbDone, inbox: buildInbox(files, { tripDis: new Set([...local, ...dbDone]) }) };
}

export function withTimeout(promise, ms, what) {
  let t;
  return Promise.race([promise, new Promise((_, no) => { t = setTimeout(() => no(new Error(`${what}: no answer after ${Math.round(ms / 1000)} seconds`)), ms); })]).finally(() => clearTimeout(t));
}

// Invoices already read, kept on this device: closing the screen must not mean paying to read them again.
const KNOWN_KEY = "mye_gr_invoice_di";
export function loadKnownInvoices(store) {
  try { return new Map(Object.entries(JSON.parse(store.getItem(KNOWN_KEY) || "{}")).filter(([, v]) => v && v.di)); } catch { return new Map(); }
}
export function saveKnownInvoices(store, known) {
  try { store.setItem(KNOWN_KEY, JSON.stringify(Object.fromEntries([...known].slice(-1000)))); } catch { /* only a saving, never needed */ }
}

// Party DIs taken from Drive need their invoice. Reads the invoices filed beside them, a few at a time, until every one is found.
// onAttach({itemId, file, partyName}) is called the moment an invoice is matched, never held back until the end.
// known: Map(invoice no -> {di, partyName}), kept by the caller so no invoice is read twice.
export async function findPartyInvoices({ items, files, known, download, scan, onAttach, onProgress, limit = 3 }) {
  const need = new Map((items || []).filter((x) => x.status === "done" && x.orderType === "party" && !x.invoiceFile && x.file?._gr).map((x) => [x.file._gr.di, x]));
  const attach = [], failures = [];
  // A remembered DI that belongs to no GR in Drive may be a misread: forget it and read that invoice again.
  const grDis = new Set((files || []).map((f) => diFromGrName(f.name)).filter(Boolean));
  const trusted = (no) => known.has(no) && (need.has(known.get(no).di) || grDis.has(known.get(no).di));
  const list = invoiceCandidates(files, [...need.values()].map((x) => x.file._gr));
  // Invoices whose DI is already known go first: they cost nothing.
  list.sort((a, b) => (trusted(invoiceNoFromName(b.name)) ? 1 : 0) - (trusted(invoiceNoFromName(a.name)) ? 1 : 0));
  let next = 0, n = 0;
  const worker = async () => {
    while (next < list.length && need.size > 0) {
      const f = list[next++], no = invoiceNoFromName(f.name);
      const isKnown = trusted(no);
      if (isKnown && !need.has(known.get(no).di)) continue;
      if (onProgress) onProgress(++n, list.length);
      try {
        const file = await download(f);
        if (!isKnown) known.set(no, await scan(file));
        const hit = known.get(no), item = need.get(hit.di);
        if (item) { need.delete(hit.di); const a = { itemId: item.id, file, partyName: hit.partyName || "" }; attach.push(a); if (onAttach) onAttach(a); }
      } catch (e) { failures.push({ name: f.name, error: String(e?.message || e) }); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  return { attach, missing: [...need.keys()], failures };
}

// Every page of the folder listing (callPage(n) -> {files, folders, pages}). One failed page fails the whole listing:
// a partial list would hide GRs.
export async function allInboxPages(callPage) {
  const first = await callPage(0);
  if (!first.folders) throw new Error('No folder named like "22 12 2026 GR" was found in the Add Trip Drive folder.');
  const rest = await runPool(Array.from({ length: first.pages - 1 }, (_, i) => i + 1), callPage, 3);
  if (rest.failures.length) throw new Error(rest.failures[0].error);
  return [first, ...rest.results].flatMap((r) => r.files);
}
