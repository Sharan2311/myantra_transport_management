// Public read-only page at /r/<token>: no login, no menus, no navigation. It loads ONLY the tenant's branding
// (company name/address) and the summary rows from the database function mye_volume_report(). It must not import
// the app or its data layer (checked in scripts/volume_report_route.test.mjs).
import React, { useEffect, useState, useCallback } from "react";
import { createClient } from "@supabase/supabase-js";
import { loadRuntimeConfig, RC } from "./runtime_config.js";
import { loadPublicReport } from "./volume_report_route.js";
import { fyBounds } from "./volume_report_logic.js";
import VolumeReportView from "./VolumeReportView.jsx";

const istToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const currentFyFor = ymd => (+ymd.slice(5, 7) >= 4 ? +ymd.slice(0, 4) + 1 : +ymd.slice(0, 4));
const wantedFy = today => { const q = new URLSearchParams(window.location.search).get("fy"); const n = q && /^\d{4}$/.test(q) ? +q : null; return n && n >= 2000 && n <= 2100 ? n : currentFyFor(today); };

export default function PublicVolumeReport({ token }) {
  const [state, setState] = useState({ status: "loading" });
  const [pdfErr, setPdfErr] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);

  const load = useCallback(async () => {
    setState({ status: "loading" });
    try {
      const ok = await loadRuntimeConfig();
      if (!ok || !RC.supabaseUrl || !RC.supabaseAnonKey) throw new Error("could not load this company's settings");
      const client = createClient(RC.supabaseUrl, RC.supabaseAnonKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const today = istToday(), fy = wantedFy(today);
      const r = await loadPublicReport({ token, fy, today, rpc: (fn, args) => client.rpc(fn, args) });
      setState(r.ok ? { status: "ok", report: r.report } : { status: "error", kind: r.kind, error: r.error });
    } catch (e) {
      setState({ status: "error", kind: "failed", error: `Could not load the report: ${e?.message || e}` });
    }
  }, [token]);

  useEffect(() => {
    document.title = "Volume & Turnover Statement";
    for (const [n, c] of [["robots", "noindex, nofollow"], ["referrer", "no-referrer"]]) { const m = document.createElement("meta"); m.name = n; m.content = c; document.head.appendChild(m); }
    load();
  }, [load]);

  const savePdf = async () => {
    setPdfErr(""); setPdfBusy(true);
    try {
      const { buildVolumeReportPdf } = await import("./volume_report_pdf.js");
      const { pdfFileName } = await import("./volume_report_pdf.js");
      const doc = await buildVolumeReportPdf(state.report, { company: RC.companyName, address: RC.address });
      doc.save(pdfFileName(RC.companyName, state.report));
    } catch (e) { setPdfErr(`The PDF could not be saved: ${e?.message || e}`); }
    setPdfBusy(false);
  };

  const box = { fontFamily: "system-ui, sans-serif", maxWidth: 520, margin: "60px auto", padding: 20, textAlign: "center", color: "#141414" };
  if (state.status === "loading") return <div style={box}>Loading the statement…</div>;
  if (state.status === "error") return (
    <div style={box}>
      <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>{state.kind === "invalid" ? "Link not available" : "Could not load"}</div>
      <div style={{ color: "#b00020", marginBottom: 14 }}>{state.error}</div>
      {state.kind === "failed" ? <button onClick={load} style={{ padding: "10px 18px", fontSize: 15 }}>Try again</button> : null}
    </div>
  );
  const toolbar = (
    <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
      {pdfErr ? <span role="alert" style={{ color: "#b00020", fontSize: 13 }}>{pdfErr}</span> : null}
      <button onClick={savePdf} disabled={pdfBusy} style={{ padding: "8px 14px", fontSize: 14, fontWeight: 700, background: "#000", color: "#fff", border: 0, borderRadius: 4 }}>{pdfBusy ? "Preparing…" : "Download PDF"}</button>
    </div>
  );
  return <VolumeReportView report={state.report} company={RC.companyName} address={RC.address} toolbar={toolbar} />;
}
