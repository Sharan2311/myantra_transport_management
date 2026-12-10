// One-page A4 PDF of the Volume & Turnover statement. jsPDF + jspdf-autotable are loaded only when this runs.
// Built-in PDF fonts have no rupee sign, so money is written "Rs.". Tested in scripts/volume_report_pdf.test.mjs
import { formatIN, VR_COLORS, monthLabel } from "./volume_report_logic.js";

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const fade = (h, k = 0.6) => hex(h).map(v => Math.round(v + (255 - v) * k));
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const prettyDate = ymd => `${+ymd.slice(8, 10)} ${MON[+ymd.slice(5, 7) - 1]} ${ymd.slice(0, 4)}`;

export function pdfFileName(company, report) {
  const c = String(company || "Report").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  return `${c} Volume and Turnover FY ${report.fyLabel} (${prettyDate(report.asOf)}).pdf`;
}

export async function buildVolumeReportPdf(report, { company, address }) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const L = 12, W = 186, T = report.totals, K = VR_COLORS;
  const txt = (s, x, y, o = {}) => { doc.setFont("helvetica", o.bold ? "bold" : "normal"); doc.setFontSize(o.size || 8); doc.setTextColor(...(o.color || [20, 20, 20])); doc.text(String(s), x, y, { align: o.align || "left", baseline: "alphabetic" }); };

  // top rule + header
  doc.setFillColor(0, 0, 0); doc.rect(L, 10, W, 2.2, "F");
  txt(company || "", L, 20, { bold: true, size: 15 });
  if (address) txt(address, L, 25, { size: 7.5, color: [90, 90, 90] });
  txt("VOLUME & TURNOVER STATEMENT", L + W, 19, { bold: true, size: 9, align: "right" });
  txt(`FY ${report.fyLabel}  |  as of ${prettyDate(report.asOf)}`, L + W, 24, { size: 8, align: "right", color: [90, 90, 90] });

  // four headline figures
  const boxes = [
    ["TOTAL TRIPS", formatIN(T.combinedTrips), `cement ${formatIN(T.cementTrips)}  |  husk ${formatIN(T.huskTrips)}`],
    ["TOTAL TONS", formatIN(T.combinedTons, 2), `cement ${formatIN(T.cementTons, 2)}  |  husk ${formatIN(T.huskTons, 2)}`],
    ["TURNOVER", `Rs. ${formatIN(T.turnoverLakh, 2)} lakh`, `Rs. ${formatIN(T.turnoverCrore, 2)} crore`],
    ["PER DAY", `${formatIN(T.tonsPerDay, 1)} t`, `${formatIN(T.tripsPerDay, 1)} trips  |  ${formatIN(T.days)} days`],
  ];
  const bw = W / 4;
  boxes.forEach(([a, b, c], i) => {
    const x = L + i * bw;
    doc.setDrawColor(0, 0, 0); doc.setLineWidth(0.3); doc.line(x, 31, x + bw - 3, 31);
    txt(a, x, 36, { bold: true, size: 6.5, color: [90, 90, 90] });
    txt(b, x, 44, { bold: true, size: b.length > 14 ? 11 : 14 });
    txt(c, x, 49, { size: 6.5, color: [90, 90, 90] });
  });

  // split bar (tons)
  const other = Math.max(0, +(T.cementTons - T.kodlaTons - T.gunturTons).toFixed(2));
  const parts = [["Kodla", T.kodlaTons, K.kodla], ["Guntur", T.gunturTons, K.guntur], ["Other cement", other, K.other], ["Husk", T.huskTons, K.husk]].filter(p => p[1] > 0);
  const total = parts.reduce((s, p) => s + p[1], 0) || 1;
  txt("WHERE THE TONNAGE WENT", L, 58, { bold: true, size: 7, color: [90, 90, 90] });
  let x = L;
  parts.forEach(([, v, c]) => { const w = (v / total) * W; doc.setFillColor(...hex(c)); doc.rect(x, 60, w, 5.5, "F"); x += w; });
  let lx = L;
  parts.forEach(([name, v, c]) => {
    doc.setFillColor(...hex(c)); doc.rect(lx, 68.2, 2.6, 2.6, "F");
    const s = `${name} ${formatIN(v, 2)} t (${formatIN((v / total) * 100, 1)}%)`;
    txt(s, lx + 4, 70.4, { size: 7 }); lx += 6 + doc.getTextWidth(s) + 4;
  });

  // monthly stacked horizontal bars
  let y = 80;
  txt("TONS BY MONTH", L, y, { bold: true, size: 7, color: [90, 90, 90] });
  y += 3;
  const maxT = Math.max(1, ...report.months.map(m => m.combinedTons));
  const barX = L + 20, barMax = W - 20 - 30, rowH = 4.6;
  report.months.forEach(m => {
    const f = c => (m.partial ? fade(c) : hex(c));
    const o = Math.max(0, +(m.cementTons - m.kodlaTons - m.gunturTons).toFixed(2));
    txt(m.label.replace(" 20", " '") + (m.partial ? "*" : ""), L, y + 3.4, { size: 7 });
    let bx = barX;
    [[m.kodlaTons, K.kodla], [m.gunturTons, K.guntur], [o, K.other], [m.huskTons, K.husk]].forEach(([v, c]) => {
      if (v <= 0) return; const w = (v / maxT) * barMax; doc.setFillColor(...f(c)); doc.rect(bx, y, w, 3.8, "F"); bx += w;
    });
    txt(`${formatIN(m.combinedTons, 1)} t`, bx + 1.5, y + 3.4, { size: 6.5, color: [60, 60, 60] });
    y += rowH;
  });
  if (report.bestMonth) txt(`Best full month: ${report.bestMonth.label} - ${formatIN(report.bestMonth.combinedTons, 1)} t, Rs. ${formatIN(report.bestMonth.turnoverLakh, 2)} lakh`, L, y + 3, { bold: true, size: 7.5 });
  y += 7;

  // month-by-month table
  const body = report.months.map(m => [m.label + (m.partial ? "*" : ""), m.days, formatIN(m.cementTrips), formatIN(m.cementTons, 2), formatIN(m.huskTrips), formatIN(m.huskTons, 2), formatIN(m.kodlaTons, 2), formatIN(m.gunturTons, 2), formatIN(m.combinedTrips), formatIN(m.combinedTons, 2), formatIN(m.tonsPerDay, 1), formatIN(m.tripsPerDay, 1), formatIN(m.turnoverLakh, 2)]);
  body.push(["FY to date", formatIN(T.days), formatIN(T.cementTrips), formatIN(T.cementTons, 2), formatIN(T.huskTrips), formatIN(T.huskTons, 2), formatIN(T.kodlaTons, 2), formatIN(T.gunturTons, 2), formatIN(T.combinedTrips), formatIN(T.combinedTons, 2), formatIN(T.tonsPerDay, 1), formatIN(T.tripsPerDay, 1), formatIN(T.turnoverLakh, 2)]);
  autoTable(doc, {
    startY: y, margin: { left: L, right: L }, theme: "plain",
    head: [["Month", "Days", "Cement trips", "Cement t", "Husk trips", "Husk t", "Kodla t", "Guntur t", "All trips", "All t", "t/day", "Trips/day", "Rs. lakh"]],
    body,
    styles: { font: "helvetica", fontSize: 6.6, cellPadding: { top: 1.1, bottom: 1.1, left: 1, right: 1 }, textColor: [20, 20, 20], lineColor: [210, 210, 210], lineWidth: { bottom: 0.15 } },
    headStyles: { fontStyle: "bold", fontSize: 6.2, textColor: [90, 90, 90], lineColor: [0, 0, 0], lineWidth: { bottom: 0.4 } },
    columnStyles: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, { halign: "right" }])),
    didParseCell: d => { if (d.section === "head" && d.column.index > 0) d.cell.styles.halign = "right"; if (d.section === "body" && d.row.index === body.length - 1) { d.cell.styles.fontStyle = "bold"; d.cell.styles.fillColor = [238, 238, 238]; d.cell.styles.lineColor = [0, 0, 0]; d.cell.styles.lineWidth = { top: 0.4, bottom: 0.4 }; } },
  });

  // notes
  let ny = doc.lastAutoTable.finalY + 5;
  const notes = [];
  if (report.months.some(m => m.partial)) notes.push(`* Part month: days counted up to ${prettyDate(report.asOf)}; its per-day figures use those days, and its bar is faded.`);
  notes.push("Turnover = cement quantity x freight rate for each trip, plus the husk company amount. 1 lakh = Rs. 1,00,000; 1 crore = Rs. 1,00,00,000.");
  notes.push("Kodla and Guntur are cement tons by plant (client name); other cement is shown grey. Per-day figures = combined tons or trips / days.");
  if (report.huskSince) notes.push(`Husk supply is recorded from ${prettyDate(report.huskSince)}.`);
  if (report.badDate) notes.push(`${report.badDate} record(s) with an unreadable date are not counted.`);
  txt("NOTES", L, ny, { bold: true, size: 7, color: [90, 90, 90] }); ny += 3.5;
  notes.forEach(s => doc.splitTextToSize(s, W).forEach(line => { txt(line, L, ny, { size: 6.8, color: [70, 70, 70] }); ny += 3.1; }));
  return doc;
}
