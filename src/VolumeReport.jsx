// "Volume Report" tab (owner + manager). Numbers are computed here from the trips and husk trips in the database, for the
// financial year chosen in the app's FY filter. The owner can also create / copy / turn off the public share link.
import React, { useEffect, useState, useCallback, useMemo } from "react";
import { DB, loadHuskTripsOnly, ReportShareDB } from "./db.js";
import { RC } from "./runtime_config.js";
import { aggregateMonths, buildReport, fyBounds } from "./volume_report_logic.js";
import VolumeReportView from "./VolumeReportView.jsx";

const istToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const linkFor = token => `${window.location.origin}/r/${token}`;
const btn = (bg = "#000", fg = "#fff") => ({ padding: "7px 13px", fontSize: 13, fontWeight: 700, background: bg, color: fg, border: "1px solid #000", borderRadius: 4, cursor: "pointer" });
const errBox = { color: "#b00020", fontSize: 13, margin: "6px 0" };

function SharePanel({ user }) {
  const [links, setLinks] = useState(null);
  const [label, setLabel] = useState("");
  const [err, setErr] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { try { setErr(""); setLinks(await ReportShareDB.list()); } catch (e) { setErr(`Could not load the share links: ${e.message || e}`); } }, []);
  useEffect(() => { load(); }, [load]);
  const create = async () => {
    setBusy(true); setErr(""); setMsg("");
    try { await ReportShareDB.create(label, user?.name || user?.username || ""); setLabel(""); await load(); setMsg("Link created. Tap Copy link to share it."); }
    catch (e) { setErr(`The link could not be created: ${e.message || e}`); }
    setBusy(false);
  };
  const copy = async l => {
    setErr(""); setMsg("");
    try { await navigator.clipboard.writeText(linkFor(l.token)); setMsg("Link copied."); }
    catch (e) { setErr(`Could not copy automatically. Select and copy this link yourself: ${linkFor(l.token)}`); }
  };
  const off = async l => {
    if (!window.confirm(`Turn off this link${l.label ? ` ("${l.label}")` : ""}? Anyone using it will stop seeing the report.`)) return;
    setBusy(true); setErr(""); setMsg("");
    try { await ReportShareDB.revoke(l.id); await load(); setMsg("Link turned off."); }
    catch (e) { setErr(`The link could not be turned off: ${e.message || e}`); await load(); }
    setBusy(false);
  };
  return (
    <div style={{ marginTop: 28, paddingTop: 14, borderTop: "2px solid #000", fontSize: 13.5 }}>
      <div style={{ fontSize: 11, letterSpacing: ".06em", fontWeight: 700, color: "#5a5a5a", textTransform: "uppercase" }}>Public share link</div>
      <div style={{ color: "#464646", margin: "6px 0 10px", lineHeight: 1.5 }}>Anyone who has a link can see this statement, read-only, with live numbers. It shows the current financial year. Turn a link off to stop it working.</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input value={label} onChange={e => setLabel(e.target.value)} placeholder="Who is it for? (optional)" style={{ flex: "1 1 200px", padding: 8, fontSize: 14, border: "1px solid #999", borderRadius: 4 }} />
        <button onClick={create} disabled={busy} style={btn()}>Create link</button>
      </div>
      {err ? <div role="alert" style={errBox}>{err}</div> : null}
      {msg ? <div style={{ color: "#1b6e2d", fontSize: 13, margin: "6px 0" }}>{msg}</div> : null}
      {links === null && !err ? <div style={{ margin: "10px 0", color: "#5a5a5a" }}>Loading links…</div> : null}
      {(links || []).map(l => (
        <div key={l.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "9px 0", borderBottom: "1px solid #ddd" }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700 }}>{l.label || "Untitled link"} {l.revoked_at ? <span style={{ color: "#b00020", fontWeight: 600 }}>· turned off</span> : <span style={{ color: "#1b6e2d", fontWeight: 600 }}>· on</span>}</div>
            <div style={{ fontSize: 12, color: "#5a5a5a" }}>Created {new Date(l.created_at).toLocaleDateString("en-IN")}{l.created_by ? ` by ${l.created_by}` : ""}</div>
          </div>
          {l.revoked_at ? null : (
            <div style={{ display: "flex", gap: 6 }}>
              <button onClick={() => copy(l)} style={btn("#fff", "#000")}>Copy link</button>
              <button onClick={() => off(l)} disabled={busy} style={btn("#fff", "#b00020")}>Turn off</button>
            </div>
          )}
        </div>
      ))}
      {links && links.length === 0 ? <div style={{ margin: "10px 0", color: "#5a5a5a" }}>No links yet.</div> : null}
    </div>
  );
}

export default function VolumeReport({ user, selectedFY }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [pdfErr, setPdfErr] = useState(""); const [pdfBusy, setPdfBusy] = useState(false);
  const load = useCallback(async () => {
    setErr(""); setData(null);
    try { const [trips, husk] = await Promise.all([DB.getTrips(), loadHuskTripsOnly()]); setData({ trips, husk }); }
    catch (e) { setErr(`Could not load the trips for this report: ${e.message || e}`); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const today = istToday();
  const report = useMemo(() => data && buildReport(aggregateMonths(data.trips, data.husk, fyBounds(selectedFY), today), { fy: selectedFY, today }), [data, selectedFY, today]);

  const savePdf = async () => {
    setPdfErr(""); setPdfBusy(true);
    try {
      const { buildVolumeReportPdf, pdfFileName } = await import("./volume_report_pdf.js");
      const doc = await buildVolumeReportPdf(report, { company: RC.companyName, address: RC.address });
      doc.save(pdfFileName(RC.companyName, report));
    } catch (e) { setPdfErr(`The PDF could not be saved: ${e.message || e}`); }
    setPdfBusy(false);
  };

  if (err) return <div style={{ background: "#fff", color: "#000", padding: 16, borderRadius: 6 }}><div role="alert" style={errBox}>{err}</div><button onClick={load} style={btn()}>Try again</button></div>;
  if (!report) return <div style={{ background: "#fff", color: "#000", padding: 16, borderRadius: 6 }}>Loading all trips for the report…</div>;
  const toolbar = (
    <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
      {pdfErr ? <span role="alert" style={{ color: "#b00020", fontSize: 13 }}>{pdfErr}</span> : null}
      <button onClick={load} style={btn("#fff", "#000")}>Refresh</button>
      <button onClick={savePdf} disabled={pdfBusy} style={btn()}>{pdfBusy ? "Preparing…" : "Download PDF"}</button>
    </div>
  );
  return (
    <div style={{ background: "#fff", borderRadius: 6, paddingBottom: 18 }}>
      <VolumeReportView report={report} company={RC.companyName} address={RC.address} toolbar={toolbar} />
      {user?.role && user.role.split(",").map(r => r.trim()).includes("owner") ? <div style={{ maxWidth: 980, margin: "0 auto", padding: "0 16px", color: "#141414" }}><SharePanel user={user} /></div> : null}
    </div>
  );
}
