// Volume & Turnover report — pure functions (no React, no database). Tested in scripts/volume_report_logic.test.mjs
// The same month rows come either from aggregateMonths() (in-app, from loaded trips) or from the database function
// mye_volume_report() (public link); buildReport() turns month rows into everything the page and PDF show.

const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
const r1 = x => Math.round((x + Number.EPSILON) * 10) / 10;
const num = x => (Number.isFinite(+x) ? +x : 0);

const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const validYmd = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m);

// Trip dates are text: 'YYYY-MM-DD...' (first 10 characters) or 'DD-MM-YYYY'. Anything else is a bad date (null).
export function parseTripDate(s) {
  const x = String(s ?? "").slice(0, 10);
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(x);
  if (m) return validYmd(+m[1], +m[2], +m[3]) ? x : null;
  m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(x);
  if (m) return validYmd(+m[3], +m[2], +m[1]) ? `${m[3]}-${m[2]}-${m[1]}` : null;
  return null;
}

// FY 2026-27 is fy=2027 (the app's convention).
export const fyBounds = fy => ({ from: `${fy - 1}-04-01`, to: `${fy}-03-31` });
export const fyLabel = fy => `${fy - 1}-${String(fy).slice(2)}`;

const blankMonth = month => ({
  month, cementTrips: 0, cementTons: 0, cementTurnover: 0, kodlaTons: 0, gunturTons: 0,
  huskTrips: 0, huskTons: 0, huskTurnover: 0,
});

// trips: app trips {date, qty, frRate, client}; huskTrips: {entryDate, tons, companyAmount}.
export function aggregateMonths(trips, huskTrips, bounds, today) {
  const upto = today < bounds.to ? today : bounds.to;
  const by = new Map(); let badDate = 0, huskSince = null;
  const get = k => { if (!by.has(k)) by.set(k, blankMonth(k)); return by.get(k); };
  for (const t of trips || []) {
    const d = parseTripDate(t.date);
    if (!d) { badDate++; continue; }
    if (d < bounds.from || d > upto) continue;
    const m = get(d.slice(0, 7)), q = num(t.qty), c = String(t.client || "").toLowerCase();
    m.cementTrips++; m.cementTons += q; m.cementTurnover += q * num(t.frRate);
    if (c.includes("kodla")) m.kodlaTons += q;
    if (c.includes("guntur")) m.gunturTons += q;
  }
  for (const h of huskTrips || []) {
    const d = parseTripDate(String(h.entryDate ?? "").slice(0, 10));
    if (!d) { badDate++; continue; }
    if (d < bounds.from || d > upto) continue;
    const m = get(d.slice(0, 7));
    m.huskTrips++; m.huskTons += num(h.tons); m.huskTurnover += num(h.companyAmount);
    if (!huskSince || d < huskSince) huskSince = d;
  }
  const months = [...by.values()].sort((a, b) => a.month.localeCompare(b.month)).map(m => ({
    ...m, cementTons: r2(m.cementTons), cementTurnover: r2(m.cementTurnover), kodlaTons: r2(m.kodlaTons),
    gunturTons: r2(m.gunturTons), huskTons: r2(m.huskTons), huskTurnover: r2(m.huskTurnover),
  }));
  return { months, badDate, huskSince };
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthLabel = m => `${MON[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
const nextMonth = m => { const y = +m.slice(0, 4), mm = +m.slice(5, 7); return mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, "0")}`; };
const dayNum = ymd => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 86400000;

// rows: {months, badDate, huskSince} (database rows use the same field names). today: "YYYY-MM-DD" (Asia/Kolkata).
export function buildReport(rows, { fy, today }) {
  const b = fyBounds(fy);
  const lastDay = today < b.to ? today : b.to;
  const have = new Map((rows.months || []).map(m => [m.month, m]));
  const months = [];
  if (have.size && lastDay >= b.from) {
    for (let k = b.from.slice(0, 7); k <= lastDay.slice(0, 7); k = nextMonth(k)) {
      const m = have.get(k) || blankMonth(k);
      const full = daysIn(+k.slice(0, 4), +k.slice(5, 7));
      const partial = k === lastDay.slice(0, 7) && +lastDay.slice(8, 10) < full;
      const days = partial ? +lastDay.slice(8, 10) : full;
      const combinedTrips = m.cementTrips + m.huskTrips;
      const combinedTons = r2(m.cementTons + m.huskTons);
      const combinedTurnover = r2(m.cementTurnover + m.huskTurnover);
      months.push({
        ...m, label: monthLabel(k), days, partial, combinedTrips, combinedTons, combinedTurnover,
        tripsPerDay: r1(combinedTrips / days), tonsPerDay: r1(combinedTons / days),
        turnoverLakh: r2(combinedTurnover / 1e5),
      });
    }
  }
  const sum = k => r2(months.reduce((s, m) => s + m[k], 0));
  const t = {
    cementTrips: sum("cementTrips"), cementTons: sum("cementTons"), cementTurnover: sum("cementTurnover"),
    kodlaTons: sum("kodlaTons"), gunturTons: sum("gunturTons"),
    huskTrips: sum("huskTrips"), huskTons: sum("huskTons"), huskTurnover: sum("huskTurnover"),
    combinedTrips: sum("combinedTrips"), combinedTons: sum("combinedTons"), combinedTurnover: sum("combinedTurnover"),
  };
  t.days = lastDay >= b.from ? dayNum(lastDay) - dayNum(b.from) + 1 : 0;
  t.tripsPerDay = t.days ? r1(t.combinedTrips / t.days) : 0;
  t.tonsPerDay = t.days ? r1(t.combinedTons / t.days) : 0;
  t.turnoverLakh = r2(t.combinedTurnover / 1e5);
  t.turnoverCrore = r2(t.combinedTurnover / 1e7);
  const full = months.filter(m => !m.partial);
  const bestMonth = full.length ? full.reduce((a, c) => (c.combinedTons > a.combinedTons ? c : a)) : null;
  return { fy, fyLabel: fyLabel(fy), asOf: lastDay, months, totals: t, bestMonth, huskSince: rows.huskSince || null, badDate: rows.badDate || 0 };
}

// Indian digit grouping (12,34,567.50).
export function formatIN(x, dec = 0) {
  let v = Number(x); if (!Number.isFinite(v)) v = 0;
  const neg = v < 0; v = Math.abs(v);
  const f = 10 ** dec, rounded = Math.round((v + Number.EPSILON) * f) / f;
  const [i, d] = rounded.toFixed(dec).split(".");
  const g = i.length > 3 ? i.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + i.slice(-3) : i;
  return (neg && rounded !== 0 ? "-" : "") + g + (d ? "." + d : "");
}
export const formatLakh = rupees => formatIN(num(rupees) / 1e5, 2);
export const formatCrore = rupees => formatIN(num(rupees) / 1e7, 2);

// Colours: Kodla, Guntur, husk (+ grey for cement from other clients).
export const VR_COLORS = { kodla: "#c8371e", guntur: "#3d4f5c", husk: "#b8860b", other: "#9a9a9a" };
