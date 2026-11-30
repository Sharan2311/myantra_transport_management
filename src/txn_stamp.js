// Every loan / recovery entry records when it was added and by whom (addedAt = ISO time, addedBy = person).
// `getUser` is a function so a missing `user` in some screen can never break saving an entry.
export function stamp(getUser, now = new Date()) {
  let u = null;
  try { u = typeof getUser === "function" ? getUser() : getUser; } catch (_) { u = null; }
  const by = u && (u.name || u.username);
  const out = { addedAt: now.toISOString() };
  if (by) out.addedBy = by;
  return out;
}
export function addedLabel(tx) {
  if (!tx) return "";
  const d = tx.addedAt ? new Date(tx.addedAt) : null;
  if (!d || isNaN(d)) return "Added: not recorded (older entry)";
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(d)
    .reduce((a, x) => (a[x.type] = x.value, a), {});
  return `Added ${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${String(p.dayPeriod).toLowerCase()}${tx.addedBy ? ` · ${tx.addedBy}` : ""}`;
}
