// The Volume & Turnover statement as a plain white sheet. Used by the in-app tab and by the public link.
// Presentational only: no data loading here. Tested by rendering in scripts/volume_report_view.test.mjs
import React from "react";
import { formatIN, VR_COLORS as K } from "./volume_report_logic.js";
import { prettyDate } from "./volume_report_pdf.js";

const FONT = `"Schibsted Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
const fade = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); return `rgb(${c.map(v => Math.round(v + (255 - v) * 0.6)).join(",")})`; };
const MUTED = "#5a5a5a";

export default function VolumeReportView({ report, company, address, toolbar }) {
  const T = report.totals;
  const other = Math.max(0, +(T.cementTons - T.kodlaTons - T.gunturTons).toFixed(2));
  const parts = [["Kodla", T.kodlaTons, K.kodla], ["Guntur", T.gunturTons, K.guntur], ["Other cement", other, K.other], ["Husk", T.huskTons, K.husk]].filter(p => p[1] > 0);
  const total = parts.reduce((s, p) => s + p[1], 0) || 1;
  const maxT = Math.max(1, ...report.months.map(m => m.combinedTons));
  const label = { fontSize: 11, letterSpacing: ".06em", fontWeight: 700, color: MUTED, textTransform: "uppercase" };
  const head = [["Month", "left"], ["Days"], ["Cement trips"], ["Cement t"], ["Husk trips"], ["Husk t"], ["Kodla t"], ["Guntur t"], ["All trips"], ["All t"], ["t/day"], ["Trips/day"], ["Rs. lakh"]];
  const cells = m => [m.label + (m.partial ? "*" : ""), m.days, formatIN(m.cementTrips), formatIN(m.cementTons, 2), formatIN(m.huskTrips), formatIN(m.huskTons, 2), formatIN(m.kodlaTons, 2), formatIN(m.gunturTons, 2), formatIN(m.combinedTrips), formatIN(m.combinedTons, 2), formatIN(m.tonsPerDay, 1), formatIN(m.tripsPerDay, 1), formatIN(m.turnoverLakh, 2)];
  const totalRow = ["FY to date", formatIN(T.days), formatIN(T.cementTrips), formatIN(T.cementTons, 2), formatIN(T.huskTrips), formatIN(T.huskTons, 2), formatIN(T.kodlaTons, 2), formatIN(T.gunturTons, 2), formatIN(T.combinedTrips), formatIN(T.combinedTons, 2), formatIN(T.tonsPerDay, 1), formatIN(T.tripsPerDay, 1), formatIN(T.turnoverLakh, 2)];
  const hasPartial = report.months.some(m => m.partial);

  return (
    <div style={{ background: "#fff", color: "#141414", fontFamily: FONT, maxWidth: 980, margin: "0 auto", padding: "0 0 28px" }}>
      <div style={{ borderTop: "8px solid #000", padding: "18px 16px 0" }}>
        {toolbar}
        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <div>
            <div style={{ fontSize: 24, fontWeight: 800, lineHeight: 1.1 }}>{company}</div>
            {address ? <div style={{ fontSize: 13, color: MUTED, marginTop: 3 }}>{address}</div> : null}
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: ".04em" }}>VOLUME &amp; TURNOVER STATEMENT</div>
            <div style={{ fontSize: 13, color: MUTED }}>FY {report.fyLabel} · as of {prettyDate(report.asOf)}</div>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 14, marginTop: 22 }}>
          {[
            ["Total trips", formatIN(T.combinedTrips), `cement ${formatIN(T.cementTrips)} · husk ${formatIN(T.huskTrips)}`],
            ["Total tons", formatIN(T.combinedTons, 2), `cement ${formatIN(T.cementTons, 2)} · husk ${formatIN(T.huskTons, 2)}`],
            ["Turnover", `Rs. ${formatIN(T.turnoverLakh, 2)} lakh`, `Rs. ${formatIN(T.turnoverCrore, 2)} crore`],
            ["Per day", `${formatIN(T.tonsPerDay, 1)} t`, `${formatIN(T.tripsPerDay, 1)} trips · ${formatIN(T.days)} days`],
          ].map(([a, b, c]) => (
            <div key={a} style={{ borderTop: "2px solid #000", paddingTop: 6 }}>
              <div style={label}>{a}</div>
              <div style={{ fontSize: 26, fontWeight: 800, margin: "2px 0" }}>{b}</div>
              <div style={{ fontSize: 12, color: MUTED }}>{c}</div>
            </div>
          ))}
        </div>

        <div style={{ ...label, marginTop: 26 }}>Where the tonnage went</div>
        <div style={{ display: "flex", height: 22, marginTop: 6, background: "#eee" }}>
          {parts.map(([n, v, c]) => <div key={n} title={n} style={{ width: `${(v / total) * 100}%`, background: c }} />)}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", marginTop: 8, fontSize: 12.5 }}>
          {parts.map(([n, v, c]) => (
            <span key={n}><span style={{ display: "inline-block", width: 10, height: 10, background: c, marginRight: 5 }} />{n} {formatIN(v, 2)} t ({formatIN((v / total) * 100, 1)}%)</span>
          ))}
        </div>

        <div style={{ ...label, marginTop: 26 }}>Tons by month</div>
        <div style={{ marginTop: 8 }}>
          {report.months.map(m => {
            const f = c => (m.partial ? fade(c) : c);
            const o = Math.max(0, +(m.cementTons - m.kodlaTons - m.gunturTons).toFixed(2));
            return (
              <div key={m.month} style={{ display: "flex", alignItems: "center", gap: 8, margin: "3px 0", fontSize: 12.5 }}>
                <div style={{ width: 62, flex: "none" }}>{m.label.replace(" 20", " '")}{m.partial ? "*" : ""}</div>
                <div style={{ flex: 1, display: "flex", alignItems: "center", minWidth: 0 }}>
                  <div style={{ display: "flex", height: 16, width: `${(m.combinedTons / maxT) * 82}%` }}>
                    {[[m.kodlaTons, K.kodla], [m.gunturTons, K.guntur], [o, K.other], [m.huskTons, K.husk]].filter(p => p[0] > 0).map(([v, c], i) => <div key={i} style={{ width: `${(v / m.combinedTons) * 100}%`, background: f(c) }} />)}
                  </div>
                  <span style={{ marginLeft: 6, fontSize: 12, color: MUTED, whiteSpace: "nowrap" }}>{formatIN(m.combinedTons, 1)} t</span>
                </div>
              </div>
            );
          })}
        </div>
        {report.bestMonth ? <div style={{ marginTop: 8, fontSize: 13, fontWeight: 700 }}>Best full month: {report.bestMonth.label} — {formatIN(report.bestMonth.combinedTons, 1)} t, Rs. {formatIN(report.bestMonth.turnoverLakh, 2)} lakh</div> : null}

        <div style={{ ...label, marginTop: 26 }}>Month by month</div>
        <div style={{ overflowX: "auto", marginTop: 6 }}>
          <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 12.5, minWidth: 760 }}>
            <thead>
              <tr>{head.map(([h, al], i) => <th key={h} style={{ textAlign: al || "right", padding: "6px 6px", fontSize: 11, color: MUTED, borderBottom: "2px solid #000", whiteSpace: "nowrap", position: i === 0 ? "sticky" : undefined, left: 0, background: "#fff" }}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {report.months.map(m => (
                <tr key={m.month}>{cells(m).map((c, i) => <td key={i} style={{ textAlign: i ? "right" : "left", padding: "6px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap", position: i === 0 ? "sticky" : undefined, left: 0, background: "#fff" }}>{c}</td>)}</tr>
              ))}
              <tr>{totalRow.map((c, i) => <td key={i} style={{ textAlign: i ? "right" : "left", padding: "7px 6px", fontWeight: 800, background: "#eee", borderTop: "2px solid #000", borderBottom: "2px solid #000", whiteSpace: "nowrap" }}>{c}</td>)}</tr>
            </tbody>
          </table>
        </div>
        {report.months.length === 0 ? <div style={{ padding: "14px 0", color: MUTED, fontSize: 14 }}>No trips recorded in this financial year yet.</div> : null}

        <div style={{ ...label, marginTop: 24 }}>Notes</div>
        <div style={{ fontSize: 12, color: "#464646", lineHeight: 1.55, marginTop: 4 }}>
          {hasPartial ? <div>* Part month: days counted up to {prettyDate(report.asOf)}; its per-day figures use those days, and its bar is faded.</div> : null}
          <div>Turnover = cement quantity × freight rate for each trip, plus the husk company amount. 1 lakh = Rs. 1,00,000; 1 crore = Rs. 1,00,00,000.</div>
          <div>Kodla and Guntur are cement tons by plant (client name); other cement is shown grey. Per-day figures = combined tons or trips ÷ days.</div>
          {report.huskSince ? <div>Husk supply is recorded from {prettyDate(report.huskSince)}.</div> : null}
          {report.badDate ? <div>{report.badDate} record(s) with an unreadable date are not counted.</div> : null}
        </div>
      </div>
    </div>
  );
}
