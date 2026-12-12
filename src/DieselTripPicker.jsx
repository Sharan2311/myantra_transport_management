import React from "react";

// Chooser shown when a confirmed diesel request fits more than one trip of the vehicle.
// Used on the pump phone (no money shown), and on the owner's screens (showNet adds net pay after this diesel).
export function DieselTripPicker({ C, candidates, onPick, onNone, showNet = false, busy = false }) {
  const rs = (n) => (n < 0 ? "-" : "") + "₹" + Math.abs(Math.round(n || 0)).toLocaleString("en-IN");
  return (
    <div style={{ background: C.orange + "11", border: `1.5px solid ${C.orange}`, borderRadius: 12, padding: 12 }}>
      <div style={{ fontWeight: 800, fontSize: 13, color: C.orange }}>Choose the trip this diesel goes to</div>
      <div style={{ color: C.muted, fontSize: 11, margin: "2px 0 8px" }}>
        More than one trip of this vehicle has no diesel and no driver payment. Pick the right one — a wrong pick is charged to the driver.
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {(candidates || []).map(c => (
          <button key={c.id} disabled={busy} onClick={() => onPick(c.id)}
            style={{ textAlign: "left", padding: "9px 12px", borderRadius: 10, border: `1.5px solid ${C.border}`, background: C.card, color: C.text, cursor: "pointer" }}>
            <div style={{ fontWeight: 800, fontSize: 13 }}>{c.lrNo || "—"} <span style={{ color: C.muted, fontWeight: 600, fontSize: 11 }}>· {c.date}</span></div>
            <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>DI {c.diNo || "—"} · {c.qty} MT</div>
            {showNet && c.net != null && (
              <div style={{ fontSize: 11, marginTop: 2, fontWeight: 700, color: c.net < 0 ? C.red : C.green }}>
                Net after this diesel {rs(c.net)}{c.net < 0 ? " — will go negative (employee wallet is debited)" : ""}
              </div>
            )}
          </button>
        ))}
        <button disabled={busy} onClick={onNone}
          style={{ padding: "8px 12px", borderRadius: 10, border: `1.5px dashed ${C.muted}`, background: "transparent", color: C.muted, fontWeight: 700, fontSize: 12, cursor: "pointer" }}>
          None of these — leave it unattached
        </button>
      </div>
    </div>
  );
}
