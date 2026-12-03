// Pay Selected: what is payable on a trip after the owner's "skip" choices.
// RULE (owner, Dec 2026): Pay Selected / By Employee pays the FULL balance of a trip, the party pouch included —
// nothing is held back here. The other flows that open this sheet (unpaid-list selection, selected requests,
// scanned payment) pass { holdPouch: true } and keep the old behaviour — the pouch is held for the first payment.

// Amount held on a trip: its pouch balance until released (party trips, and — for employees set to hold on all
// vehicles — any trip that was saved with a hold), otherwise 0.
export const pouchHoldOf = t => {
  if (typeof t?.pouchHold === "number") return t.pouchHold;
  return !t?.pouchReleased ? (+t?.pouchBalance || 0) : 0;
};

export function payableAfterSkips(t, s = {}, opts = {}) {
  const deducts = (+t.advance || 0) + (+t.tafal || 0)
    + (s.diesel ? 0 : (+t.dieselEstimate || 0))
    + ((+t.shortage || 0) * (+t.givenRate || 0))
    + (s.shortage ? 0 : (+t.shortageRecovery || 0))
    + (s.loan ? 0 : (+t.loanRecovery || 0))
    + (opts.holdPouch ? pouchHoldOf(t) : 0);   // only the payment-request style flows still hold the pouch
  const netDue = Math.max(0, (+t.gross || 0) - deducts);
  return { netDue, payable: Math.max(0, netDue - (+t.paidSoFar || 0)) };
}

// By Employee "select trips to pay": a trip can be ticked while any balance is still owed on it — settled or not
// (a settled trip is reopened when it is paid). The figure is the trip's plain balance, pouch included — the same
// number By Employee adds up. Select-all picks exactly those.
export const payEligible = trips => (trips || []).filter(t => Math.round((+t.balancePlain || 0) * 100) > 0);
export const paySelectionTotal = (trips, selectedIds) =>
  payEligible(trips).filter(t => selectedIds.has(t.id)).reduce((s, t) => s + (+t.balancePlain || 0), 0);
export const payOrder = trips => [...(trips || [])].sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.createdAt || "").localeCompare(b.createdAt || ""));

// ── Pay Selected with loan / wallet reduction ────────────────────────────────────────────────────────────────
// The ticked trips' total is settled partly by reducing the employee's loan and/or wallet and the rest by bank
// (the bank part carries the reference ID). Everything is allocated oldest trip first; the reductions are
// taken from the oldest trips first and the bank part covers what is left of each trip.
const r2 = x => Math.round(x * 100) / 100;

// items: [{ id, payable }] oldest first -> { alloc: {id: amount}, unallocated }
export function allocateTotal(items, total) {
  const alloc = {}; let rem = r2(+total || 0);
  for (const it of items || []) {
    const a = r2(Math.min(rem, +it.payable || 0));
    if (a > 0) { alloc[it.id] = a; rem = r2(rem - a); }
  }
  return { alloc, unallocated: rem };
}

// alloc: {id: amount}; order: ids oldest first; reduction: total taken by loan+wallet
// -> { red: {id: amount}, bank: {id: amount} } with red+bank == alloc per trip
export function splitReduction(alloc, order, reduction) {
  const red = {}, bank = {}; let rem = r2(+reduction || 0);
  for (const id of order || []) {
    const a = alloc[id] || 0;
    if (!(a > 0)) continue;
    const rd = r2(Math.min(rem, a));
    rem = r2(rem - rd);
    if (rd > 0) red[id] = rd;
    if (r2(a - rd) > 0) bank[id] = r2(a - rd);
  }
  return { red, bank };
}

// Checks the loan / wallet reduction lines. walletBal: signed, negative = employee owes the company.
export function reductionCheck({ loanDue, walletBal, loanRed, walletRed, settle, totalPayable }) {
  const errors = [];
  const lr = +loanRed || 0, wr = +walletRed || 0;
  if (lr < 0 || wr < 0) errors.push("Reductions can't be negative.");
  if (lr > (+loanDue || 0) + 0.005) errors.push("Loan reduction is more than the loan due.");
  if (wr > 0 && (+walletBal || 0) === 0) errors.push("Wallet balance is 0 — there is nothing to reduce.");
  if (settle > totalPayable + 0.5) errors.push("Bank amount plus reductions is more than the ticked trips need.");
  return { ok: errors.length === 0, errors };
}

// ── Enter an amount: the oldest trips are picked until it is covered, the last one is part-paid ───────────────
// items: [{ id, payable }] oldest first -> { ids:Set, part:{id,pay,of}|null, short }  (short = amount that no trip can take)
export function pickTripsForAmount(items, amount) {
  const ids = new Set(); let rem = r2(+amount || 0), part = null;
  if (!(rem > 0)) return { ids, part: null, short: 0 };
  for (const it of items || []) {
    const pay = r2(+it.payable || 0);
    if (!(pay > 0)) continue;
    if (rem <= 0) break;
    ids.add(it.id);
    if (rem < pay) { part = { id: it.id, pay: r2(rem), of: pay }; rem = 0; break; }
    rem = r2(rem - pay);
  }
  return { ids, part, short: r2(Math.max(0, rem)) };
}

// What to do with a trip after a payment: "settle" (balance reached zero), "reopen" (it was settled but still owes
// money — it goes back to open), or "keep". Within 50 paise of zero counts as paid in full.
export function settleDecision({ netDue, paidBefore, paidNow, wasSettled }) {
  const left = (+netDue || 0) - ((+paidBefore || 0) + (+paidNow || 0));
  if (left <= 0.5) return "settle";
  return wasSettled ? "reopen" : "keep";
}
