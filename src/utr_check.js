// Duplicate-UTR rules for recording a payment (owner, Dec 2026).
//  • "ABC 123", "abc123" and " ABC123 " are the SAME reference — case and spaces are ignored.
//  • A reference that is blank is refused when the flow requires one (By Employee).
//  • If the reference could not be looked up in the database, the save must NOT go ahead unchecked.
// One payment to several trips is saved as one line per trip with the same reference, so the same UTR on
// several lines of ONE save is normal; only a UTR that was saved EARLIER is a duplicate.

export const normalizeUtr = (u) => String(u ?? "").replace(/\s+/g, "").toUpperCase();

export const findDuplicateUtr = (payments, utr) => {
  const k = normalizeUtr(utr);
  if (!k) return null;
  return (payments || []).find((p) => normalizeUtr(p && p.utr) === k) || null;
};

// SQL ILIKE pattern that matches the reference however it was cased or spaced when it was stored
// ("A%B%C" also matches "a b c"); the caller filters the few candidates with normalizeUtr.
export const utrLikePattern = (utr) => {
  const k = normalizeUtr(utr);
  if (!k) return null;
  const esc = [...k].map((c) => (c === "%" || c === "_" || c === "\\" ? "\\" + c : c));
  return "%" + esc.join("%") + "%";
};

// -> { ok:true } | { ok:false, reason:"blank" | "lookup" | "duplicate", dup? }
export const checkUtr = ({ utr, required = false, known = [], also = [], lookupFailed = false }) => {
  const k = normalizeUtr(utr);
  if (!k) return required ? { ok: false, reason: "blank" } : { ok: true };
  const dup = findDuplicateUtr(known, utr) || findDuplicateUtr(also, utr);
  if (dup) return { ok: false, reason: "duplicate", dup };
  if (lookupFailed) return { ok: false, reason: "lookup" };
  return { ok: true };
};

// The one check every payment-recording path uses: the screen's list first, then the database (the screen list
// only holds recent payments). `ownIds` = rows of this same entry from an unconfirmed earlier try.
export const verifyUtr = async ({ utr, required = false, known = [], lookup, ownIds = new Set() }) => {
  const earlier = (known || []).filter((p) => !ownIds.has(p.id));
  let remote = [], lookupFailed = false;
  if (normalizeUtr(utr) && !findDuplicateUtr(earlier, utr)) {
    try { remote = ((await lookup(utr)) || []).filter((p) => !ownIds.has(p.id)); } catch (e) { lookupFailed = true; }
  }
  return checkUtr({ utr, required, known: earlier, also: remote, lookupFailed });
};

// Not an exact duplicate, but looks like one — a payment-screenshot reader can drop or change a digit.
//  • "near-utr": same length or one digit more/less, and at most ONE character differs (references of 8+ characters only);
//  • "same-amount": a different reference, but the rows of one earlier reference add up to this amount, same day,
//    to the same payee (names compared with spaces/case ignored, either containing the other).
const within1 = (a, b) => {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i);
};
const nm = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
export const similarPayment = (payments, { utr, amount, paidTo, date } = {}) => {
  const k = normalizeUtr(utr);
  const groups = new Map();
  for (const p of payments || []) {
    const pk = normalizeUtr(p && p.utr); if (!pk) continue;
    (groups.get(pk) || groups.set(pk, []).get(pk)).push(p);
  }
  const mk = (kind, rows) => ({ kind, rows, total: Math.round(rows.reduce((s, r) => s + (+r.amount || 0), 0) * 100) / 100 });
  if (k.length >= 8) for (const [pk, rows] of groups) if (pk !== k && pk.length >= 8 && within1(k, pk)) return mk("near-utr", rows);
  const a = +amount || 0, n = nm(paidTo);
  if (a > 0 && n && date) for (const [pk, rows] of groups) {
    if (pk === k) continue;
    const t = mk("same-amount", rows);
    const rn = nm(rows[0].paidTo);
    if (Math.abs(t.total - a) < 0.5 && rows.every((r) => r.date === date) && rn && (rn.includes(n) || n.includes(rn))) return t;
  }
  return null;
};
