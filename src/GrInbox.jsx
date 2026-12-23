import React, { useEffect, useMemo, useState } from "react";
import { buildInbox, loadInbox, tripDiSet } from "./gr_inbox.js";
import { runPool } from "./drive_multi.js";

// "Unprocessed GRs from Drive" inside Add Trip: GR files in the "DD MM YYYY GR" folders whose DI has no trip yet.
const dmy = (iso) => iso.split("-").reverse().join("-");
const s = (n) => (n === 1 ? "" : "s");

export function GrInboxView({ C, inbox, error, loading, selected, onToggle, onGroup, onAdd, onRefresh, busy = "", failures = [] }) {
  const btn = (color, off) => ({ background: color, border: "none", borderRadius: 10, color: "#fff", fontWeight: 800, fontSize: 13, padding: "11px 14px", cursor: off ? "default" : "pointer", opacity: off ? 0.5 : 1 });
  const link = { background: "none", border: "none", color: C.blue, fontWeight: 700, fontSize: 12, cursor: "pointer", padding: "4px 0" };
  const red = { background: C.red + "11", border: `1px solid ${C.red}55`, borderRadius: 10, padding: "9px 12px", color: C.red, fontSize: 12, fontWeight: 700 };
  return (
    <div style={{ background: C.card, border: `1.5px solid ${C.teal}66`, borderRadius: 14, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <div style={{ color: C.teal, fontWeight: 800, fontSize: 14 }}>📥 Unprocessed GRs from Drive</div>
        <button onClick={onRefresh} disabled={loading || !!busy} style={link}>↻ Refresh</button>
      </div>
      {loading && <div style={{ color: C.muted, fontSize: 12 }}>Checking the Drive folders…</div>}
      {error && <div style={red}>Could not check Drive: {error}</div>}
      {inbox && !loading && !error && (
        <>
          <div style={{ fontSize: 12, color: C.muted }}>
            <b style={{ color: inbox.pending ? C.orange : C.green, fontSize: 13 }}>{inbox.pending} GR{s(inbox.pending)} without a trip</b>
            {" · "}{inbox.done} already have a trip{inbox.queued > 0 && <> · {inbox.queued} already in this scan</>}
          </div>
          {inbox.pending + inbox.done + inbox.queued === 0 && <div style={{ color: C.orange, fontWeight: 700, fontSize: 13 }}>⚠ No GR files were found in the Drive folders.</div>}
          {inbox.pending === 0 && inbox.done > 0 && inbox.queued === 0 && inbox.problems.length === 0 && <div style={{ color: C.green, fontWeight: 700, fontSize: 13 }}>✓ Every GR in Drive has a trip.</div>}
          {inbox.pending > 0 && <div style={{ fontSize: 12, color: C.text }}>Tick only the GRs. You do not need to select invoices: for party orders they are picked from Drive automatically after you tap Add.</div>}
          {inbox.groups.map((g) => {
            const allOn = g.items.every((i) => selected.has(i.di));
            return (
              <div key={g.key} style={{ borderTop: `1px solid ${C.border}`, paddingTop: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 13, color: C.text }}>{dmy(g.date)} · {g.plant || "no plant folder"}</div>
                    <div style={{ fontSize: 11.5, fontWeight: 600, color: g.invoices ? C.muted : C.orange }}>{`${g.items.length} GR${s(g.items.length)} · ${g.invoices ? `${g.invoices} invoice${s(g.invoices)}, attached automatically` : "no invoices in this folder"}`}</div>
                  </div>
                  <button onClick={() => onGroup(g, !allOn)} disabled={!!busy} style={link}>{allOn ? "Clear" : "Select all"}</button>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(135px,1fr))", gap: 6, marginTop: 6 }}>
                  {g.items.map((i) => (
                    <label key={i.di} style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12.5, color: C.text, background: selected.has(i.di) ? C.teal + "22" : C.bg, borderRadius: 8, padding: "9px 8px", cursor: "pointer" }}>
                      <input type="checkbox" checked={selected.has(i.di)} disabled={!!busy} onChange={() => onToggle(i.di)} />{i.di}
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
          {inbox.problems.length > 0 && (
            <div style={{ background: "#fef3c7", border: "1px solid #f59e0b", borderRadius: 10, padding: "9px 12px", fontSize: 12, color: "#92400e" }}>
              <b>{inbox.problems.length} file{s(inbox.problems.length)} in these folders cannot be used:</b>
              {inbox.problems.map((p, i) => <div key={i}>{p.path.join(" › ")} › {p.name} — {p.reason}</div>)}
            </div>
          )}
        </>
      )}
      {failures.length > 0 && <div style={red}>{failures.length} file{s(failures.length)} could not be downloaded and {failures.length === 1 ? "was" : "were"} NOT added:{failures.map((f, i) => <div key={i} style={{ fontWeight: 500 }}>{f.name}: {f.error}</div>)}</div>}
      {inbox && !error && inbox.pending > 0 && (
        <button onClick={onAdd} disabled={!!busy || loading || selected.size === 0} style={btn(C.teal, !!busy || loading || selected.size === 0)}>{busy || `Add ${selected.size} GR${s(selected.size)}`}</button>
      )}
    </div>
  );
}

// listFiles / download / findTripDis do the network work, so this file knows nothing about Netlify or Supabase.
export function GrInbox({ C, trips, queuedDis, listFiles, download, findTripDis, onAdd, onListed }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(new Set());
  const [busy, setBusy] = useState("");
  const [failures, setFailures] = useState([]);
  const load = async () => {
    setLoading(true); setError("");
    try { const r = await loadInbox({ listFiles, findTripDis, trips }); setData(r); onListed && onListed(r.files); }
    catch (e) { setData(null); setError(String(e?.message || e)); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); /* once, when the panel opens */ }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Recounted as trips are saved and files are added, without asking Drive again.
  const inbox = useMemo(() => data && buildInbox(data.files, { tripDis: new Set([...tripDiSet(trips), ...data.dbDone]), queuedDis }), [data, trips, queuedDis]);
  const byDi = useMemo(() => new Map((inbox?.groups || []).flatMap((g) => g.items.map((i) => [i.di, { ...i, date: g.date, plant: g.plant }]))), [inbox]);
  const live = useMemo(() => new Set([...selected].filter((d) => byDi.has(d))), [selected, byDi]);
  const add = async () => {
    const picked = [...live].map((d) => byDi.get(d));
    setFailures([]); setBusy(`Downloading 0/${picked.length}…`);
    const r = await runPool(picked, async (p) => { const file = await download(p.file); file._gr = { di: p.di, date: p.date, plant: p.plant }; return file; }, 3, (d, t) => setBusy(`Downloading ${d}/${t}…`));
    setBusy(""); setSelected(new Set());
    setFailures(r.failures.map((f) => ({ name: f.item.file.name, error: f.error })));
    const files = r.results.filter(Boolean);
    if (files.length) onAdd(files);
  };
  return <GrInboxView C={C} inbox={inbox} error={error} loading={loading} selected={live} busy={busy} failures={failures} onRefresh={load} onAdd={add}
    onToggle={(di) => setSelected((p) => { const n = new Set(p); n.has(di) ? n.delete(di) : n.add(di); return n; })}
    onGroup={(g, on) => setSelected((p) => { const n = new Set(p); g.items.forEach((i) => (on ? n.add(i.di) : n.delete(i.di))); return n; })} />;
}
