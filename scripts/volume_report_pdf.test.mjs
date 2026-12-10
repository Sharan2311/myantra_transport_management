// Run: node scripts/volume_report_pdf.test.mjs   (needs pdftotext from poppler-utils to read the PDF text back)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { aggregateMonths, buildReport, fyBounds, formatIN } from "../src/volume_report_logic.js";
import { buildVolumeReportPdf, pdfFileName } from "../src/volume_report_pdf.js";
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("ok -", name); };
const tr = (date, qty, fr, client) => ({ date, qty, frRate: fr, client });
const trips = []; const husk = [];
for (let m = 4; m <= 12; m++) for (let d = 1; d <= 25; d += 3) {
  const date = `2026-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  trips.push(tr(date, 28.5, 1100, d % 2 ? "Shree Kodla" : "Shree Guntur"));
  if (m >= 10) husk.push({ entryDate: date + "T10:00:00", tons: 11, companyAmount: 4400 });
}
const rep = buildReport(aggregateMonths(trips, husk, fyBounds(2027), "2026-12-09"), { fy: 2027, today: "2026-12-09" });
const text = doc => {
  const dir = mkdtempSync(join(tmpdir(), "vr-")); const f = join(dir, "a.pdf");
  writeFileSync(f, Buffer.from(doc.output("arraybuffer")));
  return execFileSync("pdftotext", ["-layout", f, "-"], { encoding: "utf8" });
};

await t("one A4 portrait page, even with 9 months and the notes", async () => {
  const doc = await buildVolumeReportPdf(rep, { company: "M Yantra Enterprises", address: "Kodla, Karnataka" });
  assert.equal(doc.getNumberOfPages(), 1);
  const { width, height } = doc.internal.pageSize; assert.ok(Math.abs(width - 210) < 0.5 && Math.abs(height - 297) < 0.5);
});
await t("a full 12-month year still fits one page", async () => {
  const rows = aggregateMonths(trips, husk, fyBounds(2027), "2027-03-31");
  const full = buildReport({ ...rows, months: [...rows.months] }, { fy: 2027, today: "2027-03-31" });
  assert.equal(full.months.length, 12);
  const doc = await buildVolumeReportPdf(full, { company: "M Yantra Enterprises", address: "Kodla" });
  assert.equal(doc.getNumberOfPages(), 1);
});
await t("PDF shows the report totals and uses Rs. not the rupee sign", async () => {
  const doc = await buildVolumeReportPdf(rep, { company: "M Yantra Enterprises", address: "Kodla, Karnataka" });
  const s = text(doc);
  assert.ok(s.includes("M Yantra Enterprises"));
  assert.ok(s.includes(formatIN(rep.totals.combinedTons, 2)), "total tons");
  assert.ok(s.includes(formatIN(rep.totals.combinedTrips)), "total trips");
  assert.ok(s.includes(formatIN(rep.totals.turnoverLakh, 2)), "lakh");
  assert.ok(s.includes("FY to date"));
  assert.ok(s.includes("Rs."));
  assert.ok(!s.includes("₹"));
});
await t("file name", () => {
  assert.equal(pdfFileName("M Yantra Enterprises", rep), "M Yantra Enterprises Volume and Turnover FY 2026-27 (9 Dec 2026).pdf");
  assert.equal(pdfFileName("A/B: Co", rep), "A B Co Volume and Turnover FY 2026-27 (9 Dec 2026).pdf");
});
console.log(`\n${n} passed`);
