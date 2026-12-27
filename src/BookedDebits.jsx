import React from "react";

// Payment advice review: debits that are already in the app. There is nothing to choose for them, so they cannot be saved twice.
export function BookedDebits({ C, fmt, booked }) {
  if (!booked || booked.length === 0) return null;
  return (
    <div style={{ background: C.green + "11", border: `1.5px solid ${C.green}`, borderRadius: 10, padding: "12px 14px", marginBottom: 8 }}>
      <div style={{ color: C.green, fontWeight: 800, fontSize: 13, marginBottom: 6 }}>✓ Already in the app — will not be added again</div>
      {booked.map(({ line, hit }, i) => (
        <div key={(line.invoiceNo || "") + i} style={{ background: C.card, borderRadius: 8, padding: "8px 10px", marginBottom: 6, fontSize: 12, color: C.text }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}><span>{line.invoiceNo}</span><span>₹{fmt(hit.amount)}</span></div>
          <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>
            {hit.where === "open" ? "Waiting for a truck in Action Items" : "On " + hit.items.map((x) => [x.truckNo, x.lrNo && `LR ${x.lrNo}`, `₹${fmt(x.amount)}`].filter(Boolean).join(" · ")).join(", ")}
          </div>
          {!hit.sameAmount && <div style={{ fontSize: 11, color: C.orange, fontWeight: 700, marginTop: 2 }}>⚠ Amounts differ: ₹{fmt(hit.total)} in the app, ₹{fmt(hit.amount)} in this advice. Check and correct it on the vehicle if needed.</div>}
        </div>
      ))}
    </div>
  );
}

// Under a line tagged Shortage: a shortage of the same amount was typed in by hand. The owner must say it is a different one.
export function PossiblySame({ C, fmt, list, checked, onChange }) {
  if (!list || list.length === 0) return null;
  return (
    <div style={{ background: C.orange + "15", border: `1.5px solid ${C.orange}`, borderRadius: 8, padding: "9px 11px", fontSize: 11.5, color: C.text }}>
      <div style={{ color: C.orange, fontWeight: 800, marginBottom: 4 }}>⚠ Possibly already added: a shortage of the same amount is on</div>
      {list.map((x, i) => <div key={i}><b>{x.truckNo}</b>{x.lrNo ? ` · ${x.lrNo}` : ""} · ₹{fmt(x.amount)}{x.date ? ` · ${x.date}` : ""}</div>)}
      <div style={{ color: C.muted, margin: "5px 0" }}>If it is the same shortage, choose Skip.</div>
      <label style={{ display: "flex", gap: 7, alignItems: "center", fontWeight: 700, cursor: "pointer" }}>
        <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />This is a different shortage — add it
      </label>
    </div>
  );
}
