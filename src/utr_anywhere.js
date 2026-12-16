// One bank reference (UTR) must be used once, whichever screen recorded it. This lists every place a payment
// reference is stored, finds where a given UTR is already used, and words the error so the user sees WHERE.
// Case and spaces are ignored (same rule as utr_check.js).
import { normalizeUtr, utrLikePattern } from "./utr_check.js";

const rs = (n) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
const bit = (...a) => a.filter((x) => x !== undefined && x !== null && String(x).trim() !== "").join(", ");

// table + column that holds the reference, what to call it, and how to describe a row (DB column names).
export const UTR_SOURCES = [
  { table: "mye_driver_payments", col: "utr",       label: "Driver payment",  describe: (r) => bit(r.lr_no && "LR " + r.lr_no, r.truck_no, rs(r.amount), r.date, r.paid_to && "to " + r.paid_to) },
  { table: "mye_pump_payments",   col: "utr",       label: "Pump payment",    describe: (r) => bit(rs(r.amount), r.date, r.pump_name && "pump " + r.pump_name) },
  { table: "mye_expenses",        col: "utr",       label: "Expense",         describe: (r) => bit(r.label, r.category, rs(r.amount), r.date) },
  { table: "mye_gypsum_payments", col: "utr",       label: "Gypsum payment",  describe: (r) => bit(r.driver_name, rs(r.amount), r.paid_at && String(r.paid_at).slice(0, 10)) },
  { table: "mye_cash_transfers",  col: "utr",       label: "Wallet entry",    describe: (r) => bit(r.type, r.lr_no && "LR " + r.lr_no, rs(r.amount), r.date) },
  { table: "mye_husk_payments",   col: "reference", label: "Husk payment",    describe: (r) => bit(r.kind, rs(r.amount), r.date) },
  { table: "mye_husk_loans",      col: "reference", label: "Husk loan",       describe: (r) => bit(r.kind, rs(r.amount), r.date) },
];

// rows: [{ source, row }] already filtered to this UTR. -> [{ where, detail }]
export const describeUses = (rows) => (rows || []).map(({ source, row }) => ({ where: source.label, detail: source.describe(row) || "" }));

// Keep only rows whose stored reference equals the typed one (the database search is a loose pattern match).
export const keepExact = (utr, source, rows, ignoreIds = new Set()) =>
  (rows || []).filter((r) => normalizeUtr(r[source.col]) === normalizeUtr(utr) && !ignoreIds.has(r.id));

export const utrUsedMessage = (utr, uses) => {
  if (!uses || !uses.length) return "";
  const shown = uses.slice(0, 5).map((u) => `• ${u.where}${u.detail ? " — " + u.detail : ""}`);
  const more = uses.length > 5 ? `\n…and ${uses.length - 5} more` : "";
  return `UTR ${String(utr).trim()} is already used:\n${shown.join("\n")}${more}\n\nThe same bank reference cannot be recorded twice. Check the reference; if this is a different payment, the reference is wrong.`;
};

export { utrLikePattern };
