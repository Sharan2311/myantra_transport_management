// A shortage debit from Shree can reach a vehicle before the payment advice does (Shree names the vehicle by e-mail). The advice
// later lists the SAME debit note, with the same invoice number (MH2601147042) and document number (1109184554). Adding it again
// would recover the money from the driver twice. These rules recognise a debit that is already in the app. Pure functions.
const clean = (s) => String(s ?? "").replace(/\s+/g, "").toUpperCase();
const isDebitNo = (s) => /^[A-Z]{2}\d{8,}$/.test(s) || /^\d{10}$/.test(s);
const r2 = (x) => Math.round((+x || 0) * 100) / 100;
const amountOf = (l) => r2(Math.abs(+(l?.totalAmt || l?.paymentAmt || 0)));
const tokens = (text) => new Set(String(text ?? "").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean));

// The numbers that identify the debit itself. The narration is left out on purpose: it names the original load, not the debit.
export const debitNos = (line) => [...new Set([clean(line?.invoiceNo), clean(line?.sapDoc)])].filter(isDebitNo);
export const debitNoInText = (text) => [...tokens(text)].find((x) => /^[A-Z]{2}\d{8,}$/.test(x)) || "";

const owed = (v) => (v?.shortageTxns || []).filter((x) => x && x.type !== "recovery" && x.type !== "recovery_prev");

// ctx = { vehicles, actionItems }. null = not in the app yet.
export const findBookedDebit = (line, ctx) => {
  const nos = debitNos(line);
  if (!nos.length) return null;
  const has = (text) => { const k = tokens(text); return nos.some((x) => k.has(x)); };
  const amount = amountOf(line);
  const items = (ctx?.vehicles || []).flatMap((v) => owed(v).filter((x) => has(x.note)).map((x) => ({ truckNo: v.truckNo, lrNo: x.lrNo || "", date: x.date || "", amount: r2(x.amount) })));
  if (items.length) { const total = r2(items.reduce((s, x) => s + x.amount, 0)); return { where: "vehicle", items, total, amount, sameAmount: Math.abs(total - amount) < 1 }; }
  const open = (ctx?.actionItems || []).filter((a) => a?.type === "unassigned_shortage" && (a.status || "open") === "open" && has(a.note));
  if (open.length) { const total = r2(open.reduce((s, a) => s + (+a.amount || 0), 0)); return { where: "open", items: [], total, amount, sameAmount: Math.abs(total - amount) < 1 }; }
  return null;
};

const firstHit = (ctxs, f) => { for (const c of ctxs || []) { const h = c && f(c); if (h) return h; } return null; };

// ctxs: this phone's data, then what was just read from the database (this phone's copy can be old).
export const splitBooked = (lines, ctxs) => {
  const booked = [], open = [];
  (lines || []).forEach((line) => { const hit = firstHit(ctxs, (c) => findBookedDebit(line, c)); if (hit) booked.push({ line, hit }); else open.push(line); });
  return { booked, open };
};

// Lines the user is about to save that turn out to be in the database already, unknown to this phone.
export const newlyBooked = (lines, knownCtxs, fresh) =>
  splitBooked(splitBooked((lines || []).filter((l) => l._tag === "shortage" || l._tag === "debit"), knownCtxs).open, [fresh]).booked;

// The PDF scan can also return shortages without a debit number: { lrNo, deduction, ref }.
export const shortLineBooked = (s, ctxs) => {
  const byRef = firstHit(ctxs, (c) => findBookedDebit({ invoiceNo: s?.ref, totalAmt: s?.deduction }, c));
  if (byRef) return byRef;
  const lr = clean(s?.lrNo), amount = r2(Math.abs(+s?.deduction || 0));
  if (!lr || !amount) return null;
  return firstHit(ctxs, (c) => {
    const items = (c.vehicles || []).flatMap((v) => owed(v).filter((x) => clean(x.lrNo) === lr && Math.abs(r2(x.amount) - amount) < 1).map((x) => ({ truckNo: v.truckNo, lrNo: x.lrNo, date: x.date || "", amount: r2(x.amount) })));
    return items.length ? { where: "vehicle", items, total: items[0].amount, amount, sameAmount: true } : null;
  });
};

// A check that never answers must not leave the save hanging.
export const answerWithin = (promise, ms) => {
  let t;
  return Promise.race([promise, new Promise((_, no) => { t = setTimeout(() => no(new Error(`no answer after ${Math.round(ms / 1000)} seconds`)), ms); })]).finally(() => clearTimeout(t));
};

// Shortages typed in by hand carry no debit number, so the same amount around the same time only means "possibly the same".
// The owner decides; the app never decides for him. [] = nothing similar.
const DAY = 86400000, WINDOW = 60;
const hasDebitNo = (note) => /\b[A-Z]{2}\d{10}\b/i.test(String(note ?? "")) || /\bdebit(?: note)? \d{10}\b/i.test(String(note ?? ""));
export const sameAmountByHand = (line, ctxs) => {
  const amount = amountOf(line);
  if (!debitNos(line).length || !amount) return [];
  const at = Date.parse(line.invDate || ""), out = new Map();
  (ctxs || []).forEach((c) => (c?.vehicles || []).forEach((v) => owed(v).forEach((x) => {
    if (Math.abs(r2(x.amount) - amount) >= 1 || hasDebitNo(x.note)) return;
    const gap = Math.abs(Date.parse(x.date || "") - at) / DAY;
    if (gap > WINDOW) return;   // an unreadable date gives NaN, which is kept
    out.set([v.truckNo, x.id || "", x.lrNo || "", x.date || ""].join("|"), { truckNo: v.truckNo, lrNo: x.lrNo || "", date: x.date || "", amount: r2(x.amount) });
  })));
  return [...out.values()];
};
export const unresolvedSame = (lines, ctxs) => (lines || []).filter((l) => l._tag === "shortage" && !l._notSame && sameAmountByHand(l, ctxs).length > 0);
