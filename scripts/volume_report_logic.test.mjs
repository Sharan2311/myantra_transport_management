// Run: node scripts/volume_report_logic.test.mjs
import assert from "node:assert/strict";
import {
  parseTripDate, fyBounds, aggregateMonths, buildReport, formatIN, formatLakh, formatCrore, monthLabel,
} from "../src/volume_report_logic.js";
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok -", name); };
const tr = (date, qty, fr, client = "Shree Kodla", o = {}) => ({ id: Math.random(), date, qty, frRate: fr, client, lrNo: "SK1", ...o });
const hk = (entryDate, tons, amt) => ({ id: Math.random(), entryDate, tons, companyAmount: amt });

t("date parsing: ISO with time, plain ISO, DD-MM-YYYY, junk", () => {
  assert.equal(parseTripDate("2026-04-05"), "2026-04-05");
  assert.equal(parseTripDate("2026-04-05T10:11:12"), "2026-04-05");
  assert.equal(parseTripDate("2026-04-05 10:11"), "2026-04-05");
  assert.equal(parseTripDate("05-04-2026"), "2026-04-05");
  assert.equal(parseTripDate("5-4-2026"), null);
  assert.equal(parseTripDate(""), null); assert.equal(parseTripDate(null), null);
  assert.equal(parseTripDate("2026-13-40"), null);
});
t("financial year bounds", () => {
  assert.deepEqual(fyBounds(2027), { from: "2026-04-01", to: "2027-03-31" });
});
t("aggregate: cement by month, kodla / guntur split, turnover = qty*frRate", () => {
  const rows = aggregateMonths([
    tr("2026-04-02", 30, 1000, "Shree Cement Kodla"),
    tr("05-04-2026", 20, 500, "Shree Guntur"),
    tr("2026-05-01T08:00:00", 10, 100, "Other"),
    tr("2026-03-31", 99, 99, "Shree Kodla"),       // before FY
    tr("garbage", 5, 5),                           // bad date, ignored but counted
  ], [], fyBounds(2027), "2026-12-09");
  assert.equal(rows.months.length, 2);
  const a = rows.months[0];
  assert.equal(a.month, "2026-04");
  assert.equal(a.cementTrips, 2); assert.equal(a.cementTons, 50);
  assert.equal(a.cementTurnover, 30 * 1000 + 20 * 500);
  assert.equal(a.kodlaTons, 30); assert.equal(a.gunturTons, 20);
  assert.equal(rows.months[1].cementTons, 10);
  assert.equal(rows.badDate, 1);
});
t("aggregate: nothing after today and nothing after FY end", () => {
  const r = aggregateMonths([tr("2026-12-10", 10, 10), tr("2027-04-01", 10, 10)], [], fyBounds(2027), "2026-12-09");
  assert.equal(r.months.length, 0);
});
t("aggregate: husk by entryDate first 10 chars, tons and companyAmount; husk since = first date", () => {
  const r = aggregateMonths([], [hk("2026-10-15T09:00:00", 10.5, 5000), hk("2026-10-20", 4, 2000.5), hk("2026-11-02", 1, 100)], fyBounds(2027), "2026-12-09");
  assert.equal(r.months[0].huskTrips, 2); assert.equal(r.months[0].huskTons, 14.5); assert.equal(r.months[0].huskTurnover, 7000.5);
  assert.equal(r.huskSince, "2026-10-15");
});
t("clinker row is counted like any trip (owner decision)", () => {
  const r = aggregateMonths([tr("2026-04-02", 10, 100, "x", { lrNo: "CLK-1" })], [], fyBounds(2027), "2026-12-09");
  assert.equal(r.months[0].cementTrips, 1);
});

const sample = () => aggregateMonths([
  tr("2026-04-02", 30, 1000, "Kodla"), tr("2026-04-30", 20, 1000, "Guntur"),
  tr("2026-05-10", 40, 1000, "Kodla"),
  tr("2026-12-01", 10, 1000, "Kodla"), tr("2026-12-09", 10, 1000, "Guntur"),
], [hk("2026-12-02", 5, 3000)], fyBounds(2027), "2026-12-09");

t("report: days per month, current month partial = day of today, totals days = today - start + 1", () => {
  const rep = buildReport(sample(), { fy: 2027, today: "2026-12-09" });
  const byM = Object.fromEntries(rep.months.map(m => [m.month, m]));
  assert.equal(byM["2026-04"].days, 30); assert.equal(byM["2026-05"].days, 31);
  assert.equal(byM["2026-12"].days, 9); assert.equal(byM["2026-12"].partial, true);
  assert.equal(byM["2026-04"].partial, false);
  assert.equal(rep.totals.days, 253); // 1 Apr -> 9 Dec inclusive
});
t("report: per-day averages to 1 decimal, lakh to 2 decimals", () => {
  const rep = buildReport(sample(), { fy: 2027, today: "2026-12-09" });
  const apr = rep.months.find(m => m.month === "2026-04");
  assert.equal(apr.tonsPerDay, 1.7);          // 50 / 30
  assert.equal(apr.tripsPerDay, 0.1);         // 2 / 30 -> 0.07 -> 0.1
  assert.equal(apr.turnoverLakh, 0.5);        // 50,000 / 1e5
  const dec = rep.months.find(m => m.month === "2026-12");
  assert.equal(dec.combinedTrips, 3);         // 2 cement + 1 husk
  assert.equal(dec.combinedTons, 25);
  assert.equal(dec.combinedTurnover, 20000 + 3000);
});
t("report: monthly rows sum exactly to the totals", () => {
  const rep = buildReport(sample(), { fy: 2027, today: "2026-12-09" });
  const sum = k => Math.round(rep.months.reduce((s, m) => s + m[k], 0) * 100) / 100;
  for (const k of ["cementTrips", "cementTons", "cementTurnover", "huskTrips", "huskTons", "huskTurnover", "kodlaTons", "gunturTons", "combinedTrips", "combinedTons", "combinedTurnover"])
    assert.equal(sum(k), rep.totals[k], k);
  assert.equal(rep.totals.combinedTrips, 6); // 5 cement + 1 husk
});
t("report: best FULL month ignores the partial one (even when the partial month is bigger)", () => {
  const rows = aggregateMonths([tr("2026-04-02", 50, 1000), tr("2026-05-10", 40, 1000), tr("2026-12-02", 500, 1000)], [], fyBounds(2027), "2026-12-09");
  const rep = buildReport(rows, { fy: 2027, today: "2026-12-09" });
  assert.equal(rep.bestMonth.month, "2026-04");
});
t("report: past FY uses full days and all months; empty FY gives no months", () => {
  const rows = aggregateMonths([tr("2025-04-02", 10, 10)], [], fyBounds(2026), "2026-12-09");
  const rep = buildReport(rows, { fy: 2026, today: "2026-12-09" });
  assert.equal(rep.totals.days, 365); assert.equal(rep.months.every(m => !m.partial), true);
  const e = buildReport(aggregateMonths([], [], fyBounds(2027), "2026-12-09"), { fy: 2027, today: "2026-12-09" });
  assert.equal(e.months.length, 0); assert.equal(e.totals.combinedTons, 0);
});
t("indian number format", () => {
  assert.equal(formatIN(0), "0"); assert.equal(formatIN(999), "999"); assert.equal(formatIN(1000), "1,000");
  assert.equal(formatIN(126172.64, 2), "1,26,172.64"); assert.equal(formatIN(110373000, 0), "11,03,73,000");
  assert.equal(formatIN(-1234567.5, 1), "-12,34,567.5"); assert.equal(formatIN(1.005, 2), "1.01");
  assert.equal(formatLakh(110373000), "1,103.73"); assert.equal(formatCrore(110373000), "11.04");
  assert.equal(formatIN(NaN), "0");
});
t("month label", () => { assert.equal(monthLabel("2026-04"), "Apr 2026"); });
console.log(`\n${n} passed`);
