// When a trip's net pay would go below zero, the transporter covers it from the trip's own deductions, in this order:
//   1. tafal   -> toward 0, only as much as needed
//   2. pouch   -> toward 0, only as much as needed (a RELEASED pouch is already payable and is left alone)
// Shortage recovery and loan recovery are never touched. Anything still negative is returned as `short` so the caller
// can go on (owner choice / wallet debit). Pure: no state, no database.
const n = (v) => +v || 0;

export const coverNegativeNet = ({ net, tafal, pouch, pouchReleased = false }) => {
  let need = net < 0 ? -net : 0;
  const t = Math.max(0, n(tafal)), p = Math.max(0, n(pouch));
  const tafalCut = Math.min(t, need); need -= tafalCut;
  const pouchCut = pouchReleased ? 0 : Math.min(p, need); need -= pouchCut;
  const round = (x) => Math.round(x * 100) / 100;
  return { tafal: round(t - tafalCut), pouch: round(p - pouchCut), tafalCut: round(tafalCut), pouchCut: round(pouchCut), short: round(need), netAfter: round(net + tafalCut + pouchCut) };
};

// What is kept on the trip (trip.negCover): running totals, so editing a trip twice keeps the whole history.
export const mergeCover = (prev, cut, { by = "", at = "" } = {}) => {
  if (!cut || (!cut.tafalCut && !cut.pouchCut)) return prev || null;
  const p = prev || {};
  return {
    ...p,
    tafalCut: Math.round(((p.tafalCut || 0) + cut.tafalCut) * 100) / 100,
    pouchCut: Math.round(((p.pouchCut || 0) + cut.pouchCut) * 100) / 100,
    short: cut.short, by, at,
  };
};

const rs = (x) => "₹" + Math.round(n(x)).toLocaleString("en-IN");
export const coverText = (c) => {
  if (!c) return "";
  const emp = +c.employeeCovered || 0;
  if (!c.tafalCut && !c.pouchCut && !emp) return "";
  const parts = [];
  if (c.tafalCut) parts.push(`tafal reduced by ${rs(c.tafalCut)}`);
  if (c.pouchCut) parts.push(`pouch reduced by ${rs(c.pouchCut)}`);
  if (emp) parts.push(`${rs(emp)} taken from the employee's other trips (${(c.employeeFrom || []).map((f) => `LR ${f.lrNo} ${rs(f.amount)}`).join(", ")})`);
  const left = Math.max(0, (+c.short || 0) - emp);
  return `Net was negative: ${parts.join(", ")}` + (left > 0 ? `; still short ${rs(left)}` : "; trip now covered");
};
