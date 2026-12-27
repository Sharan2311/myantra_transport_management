// Run: node scripts/debit_booked.test.mjs — a Shree debit note that is already on a vehicle must never be added again by a payment advice.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { debitNos, debitNoInText, findBookedDebit, splitBooked, shortLineBooked, newlyBooked, answerWithin, sameAmountByHand, unresolvedSame } from "../src/debit_booked.js";
import { parseAdviceMail } from "../src/advice_mail.js";
let n = 0; const t = async (name, f) => { await f(); n++; console.log("ok -", name); };

// The entry the GR download run writes after Shree names the vehicle.
const fromMail = { id: "DEB1109184554", type: "shortage", date: "2026-12-26", qty: 0, lrNo: "SKLC1", amount: 5148,
  note: "Shree shortage debit 1109184554 (MH2601147042), 13 bags, MH SANGLI SC TR. Vehicle per Shree e-mail 2026-12-28" };
const V = (truckNo, ...shortageTxns) => ({ truckNo, shortageTxns });
const line = (o) => ({ invoiceNo: "MH2601147042", sapDoc: "1109184554", docType: "Debit Note", totalAmt: -5148, paymentAmt: -5148, narration: "SHORTAGE AG INV1108364788-0.650 TO", ...o });

await t("same debit in the advice is recognised by invoice number and by document number", () => {
  const ctx = { vehicles: [V("KA01A1"), V("KA02B2", fromMail)] };
  for (const l of [line(), line({ sapDoc: null }), line({ invoiceNo: "MH 2601147042", sapDoc: "" }), line({ invoiceNo: "1109184554", sapDoc: null })]) {
    const h = findBookedDebit(l, ctx);
    assert.equal(h.where, "vehicle"); assert.equal(h.items[0].truckNo, "KA02B2"); assert.equal(h.items[0].lrNo, "SKLC1"); assert.equal(h.total, 5148); assert.equal(h.sameAmount, true);
  }
});
await t("a different debit is not blocked, even for the same amount or the same original load", () => {
  const ctx = { vehicles: [V("KA02B2", fromMail, { type: "shortage", amount: 9900, note: "Shree debit note 1108432094 (inv KR2602013625) UTR 1960859540" })] };
  assert.equal(findBookedDebit(line({ invoiceNo: "MH2601147044", sapDoc: "1109184564" }), ctx), null);
  // KR2602013625 is the freight invoice of the load, not a debit; the narration names the load too
  assert.equal(findBookedDebit(line({ invoiceNo: "MH2601999999", sapDoc: "1109999999", narration: "SHORTAGE AG INV1109184554-1 TO" }), ctx), null);
});
await t("numbers must match whole: no match inside a longer number", () => {
  const ctx = { vehicles: [V("X", { type: "shortage", amount: 1, note: "UTR 91109184554 / AMH2601147042 / MH26011470421" })] };
  assert.equal(findBookedDebit(line(), ctx), null);
});
await t("a recovery entry is not a booked debit", () => {
  assert.equal(findBookedDebit(line(), { vehicles: [V("X", { ...fromMail, type: "recovery" })] }), null);
});
await t("a debit split over two vehicles counts as booked with the total of both", () => {
  const h = findBookedDebit(line(), { vehicles: [V("A", { ...fromMail, amount: 3000 }), V("B", { ...fromMail, amount: 2148 })] });
  assert.equal(h.items.length, 2); assert.equal(h.total, 5148); assert.equal(h.sameAmount, true);
});
await t("booked with another amount: still not added again, but flagged", () => {
  const h = findBookedDebit(line({ totalAmt: -5200 }), { vehicles: [V("A", fromMail)] });
  assert.equal(h.where, "vehicle"); assert.equal(h.sameAmount, false); assert.equal(h.total, 5148); assert.equal(h.amount, 5200);
});
await t("paise rounding by Shree (…0.01) is the same amount", () => {
  assert.equal(findBookedDebit(line({ totalAmt: -5148.01 }), { vehicles: [V("A", fromMail)] }).sameAmount, true);
});
await t("a debit still waiting for a truck in Action Items is not added a second time; a closed one does not block", () => {
  const ai = { type: "unassigned_shortage", status: "open", amount: 5148, note: "Debit note MH2601147042 — ask Shree for the vehicle-wise detail" };
  assert.equal(findBookedDebit(line(), { vehicles: [], actionItems: [ai] }).where, "open");
  assert.equal(findBookedDebit(line(), { vehicles: [], actionItems: [{ ...ai, status: "dismissed" }] }), null);
  assert.equal(findBookedDebit(line(), { vehicles: [], actionItems: [{ ...ai, type: "extra_deduction" }] }), null);
});
await t("expense lines, freight invoices and empty data never match", () => {
  assert.deepEqual(debitNos({ invoiceNo: "EXPLINE-0" }), []);
  assert.deepEqual(debitNos({ invoiceNo: "PMYE107027100045", sapDoc: null }), []);
  for (const c of [undefined, {}, { vehicles: null, actionItems: null }, { vehicles: [{ truckNo: "A" }, null] }]) assert.equal(findBookedDebit(line(), c), null);
  assert.equal(findBookedDebit(null, { vehicles: [V("A", fromMail)] }), null);
});
await t("splitBooked: booked lines leave the list of things to save, the rest keep their tags", () => {
  const other = line({ invoiceNo: "MH2601147044", sapDoc: "1109184564", _tag: "shortage", _truckNo: "Z" });
  const r = splitBooked([line({ _tag: "shortage", _truckNo: "KA02B2" }), other], [{ vehicles: [V("KA02B2", fromMail)] }]);
  assert.deepEqual(r.open, [other]); assert.equal(r.booked.length, 1); assert.equal(r.booked[0].line.invoiceNo, "MH2601147042");
});
await t("the phone's copy is old but the database has the entry: still booked", () => {
  const r = splitBooked([line()], [{ vehicles: [V("KA02B2")] }, { vehicles: [V("KA02B2", fromMail)] }, null]);
  assert.equal(r.booked.length, 1); assert.equal(r.open.length, 0);
});
await t("newlyBooked: only lines about to be saved that this phone did not know about", () => {
  const old = { vehicles: [V("A")] }, fresh = { vehicles: [V("A", fromMail)] };
  assert.equal(newlyBooked([line({ _tag: "shortage" })], [old], fresh).length, 1);
  assert.equal(newlyBooked([line({ _tag: "debit" })], [old], fresh).length, 1);
  assert.equal(newlyBooked([line({ _tag: "skip" }), line()], [old], fresh).length, 0);
  assert.equal(newlyBooked([line({ _tag: "shortage" })], [fresh], fresh).length, 0);
});
await t("scanned PDF 'shortages' rows: matched by reference, or by LR and amount together", () => {
  const ctx = [{ vehicles: [V("KA02B2", fromMail)] }];
  assert.ok(shortLineBooked({ lrNo: "", deduction: 5148, ref: "MH2601147042" }, ctx));
  assert.ok(shortLineBooked({ lrNo: "sklc1", deduction: 5148.01, ref: null }, ctx));
  assert.equal(shortLineBooked({ lrNo: "SKLC1", deduction: 700 }, ctx), null);
  assert.equal(shortLineBooked({ lrNo: "SKLC2", deduction: 5148 }, ctx), null);
  assert.equal(shortLineBooked({ lrNo: "", deduction: 5148 }, [{ vehicles: [V("A", { ...fromMail, lrNo: "" })] }]), null);
});
await t("an Action Item's debit number is carried on to the vehicle entry", () => {
  assert.equal(debitNoInText("Debit note MH2601147042 — ask Shree"), "MH2601147042");
  assert.equal(debitNoInText("From payment advice — no truck identified at review time"), "");
});
await t("a real payment-advice line (e-mail format) gives the numbers we match on", () => {
  const mail = "We have made payment for Rs. 100.00 dated 28.09.2026 vide UTR No. 1960859540\n" +
    "| 1 | Debit Note | MH2601147042 | 26.12.2026 | 5,148.00- | 0.00 | 0.00 | 5,148.00- | SHORTAGE AG INV1108364788-0.650 TO | 1109184554 |  |";
  const a = parseAdviceMail(mail);
  assert.deepEqual(debitNos(a.invoices[0]), ["MH2601147042", "1109184554"]);
  assert.ok(findBookedDebit(a.invoices[0], { vehicles: [V("KA02B2", fromMail)] }));
});

await t("a database check that does not answer, or fails, is an error — never 'nothing found'", async () => {
  await assert.rejects(answerWithin(new Promise(() => {}), 1000 / 50), /no answer/);
  await assert.rejects(answerWithin(Promise.reject(new Error("offline")), 1000), /offline/);
  assert.equal(await answerWithin(Promise.resolve(7), 1000), 7);
});

// Real case: advice of 18 Aug 2026 lists TL2601032863 for 8,910; the owner had typed the same shortage in by hand, without the debit number.
const hand = { id: "h1", type: "shortage", date: "2026-08-19", qty: 0, lrNo: "SKLC1216", amount: 8910, note: "Manual/prev-year LR" };
const aug = (o) => line({ invoiceNo: "TL2601032863", sapDoc: "1108076653", invDate: "2026-08-18", totalAmt: -8910, ...o });
await t("a hand-typed shortage of the same amount is not proof, so it is reported as possibly the same — not as booked", () => {
  const ctx = [{ vehicles: [V("AP16TE1255", hand)] }];
  assert.equal(findBookedDebit(aug(), ctx[0]), null);
  assert.deepEqual(sameAmountByHand(aug(), ctx), [{ truckNo: "AP16TE1255", lrNo: "SKLC1216", date: "2026-08-19", amount: 8910 }]);
  assert.equal(sameAmountByHand(aug({ totalAmt: -8910.01 }), ctx).length, 1);
});
await t("not reported: another amount, a recovery, an entry with its own debit number, an entry months away, an expense line", () => {
  const f = (e, l = aug()) => sameAmountByHand(l, [{ vehicles: [V("A", { ...hand, ...e })] }]).length;
  assert.equal(f({ amount: 8900 }), 0); assert.equal(f({ type: "recovery" }), 0);
  assert.equal(f({ note: "Shree debit note 1108432094 (inv KR2602013625) UTR 1960859540" }), 0);
  assert.equal(f({ date: "2026-05-01" }), 0); assert.equal(f({ date: "2026-07-12" }), 1);
  assert.equal(f({}, aug({ invoiceNo: "EXPLINE-0", sapDoc: null })), 0);
});
await t("a note that carries only a UTR still counts as typed without a debit number", () => {
  assert.equal(sameAmountByHand(aug(), [{ vehicles: [V("A", { ...hand, note: "Payment advice UTR:1847141633 (assigned later via Action Items)" })] }]).length, 1);
});
await t("the same entry in the phone's copy and in the database is listed once; a missing date is still reported", () => {
  const c = { vehicles: [V("A", { ...hand, date: "" })] };
  assert.equal(sameAmountByHand(aug({ invDate: null }), [c, c, null]).length, 1);
});
await t("saving waits only for shortages that are possibly the same and not yet confirmed as different", () => {
  const ctx = [{ vehicles: [V("A", hand)] }];
  assert.equal(unresolvedSame([aug({ _tag: "shortage" })], ctx).length, 1);
  assert.equal(unresolvedSame([aug({ _tag: "shortage", _notSame: true })], ctx).length, 0);
  assert.equal(unresolvedSame([aug({ _tag: "skip" }), aug({ _tag: "debit" }), aug()], ctx).length, 0);
});

const require = createRequire(import.meta.url);
const { buildSync } = require("esbuild"); const React = require("react"); const { renderToStaticMarkup } = require("react-dom/server");
const dir = join(process.cwd(), "node_modules", ".cache", "bd-test"); mkdirSync(dir, { recursive: true });
const out = join(dir, "b.mjs");
buildSync({ entryPoints: ["src/BookedDebits.jsx"], bundle: true, format: "esm", platform: "node", outfile: out, external: ["react"], jsx: "transform" });
const { BookedDebits, PossiblySame } = await import(pathToFileURL(out).href);
const C = { card: "#fff", text: "#111", muted: "#888", green: "#0a0", orange: "#e80" };
const html = (booked) => renderToStaticMarkup(React.createElement(BookedDebits, { C, fmt: (x) => Number(x).toLocaleString("en-IN"), booked }));
await t("the review screen says which vehicle has it and that it is not added again", () => {
  const h = html(splitBooked([line()], [{ vehicles: [V("KA02B2", fromMail)] }]).booked);
  for (const s of ["MH2601147042", "KA02B2", "SKLC1", "5,148", "not be added again"]) assert.ok(h.includes(s), s);
  assert.ok(!h.includes("differ"));
});
await t("the review screen warns when the amounts differ, and shows nothing when there is nothing", () => {
  const h = html(splitBooked([line({ totalAmt: -5200 })], [{ vehicles: [V("KA02B2", fromMail)] }]).booked);
  assert.ok(h.includes("differ") && h.includes("5,200") && h.includes("5,148"));
  assert.equal(html([]), "");
});
await t("the possibly-same box names the vehicle, LR and amount and asks for a clear confirmation", () => {
  const h = (list) => renderToStaticMarkup(React.createElement(PossiblySame, { C, fmt: (x) => Number(x).toLocaleString("en-IN"), list, checked: false, onChange: () => {} }));
  const x = h(sameAmountByHand(aug(), [{ vehicles: [V("AP16TE1255", hand)] }]));
  for (const s of ["AP16TE1255", "SKLC1216", "8,910", "Skip", "checkbox"]) assert.ok(x.includes(s), s);
  assert.equal(h([]), "");
});
console.log(n + " tests passed");
