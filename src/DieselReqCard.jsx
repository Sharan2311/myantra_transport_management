import React from "react";
import { isClosedNoLoan } from "./diesel_loan.js";
import { isMurumDiesel } from "./diesel_material.js";
import { fullTankPending, FULL_TANK_LABEL } from "./diesel_full_tank.js";

// One diesel request card, used by every Diesel sub-tab, so a request shows the same facts wherever it is seen.
// Everything it needs comes in as props (colours, formatters), so it can be rendered on its own in tests.
// It draws no buttons; each tab passes its own actions as children.
export function DieselReqCard({ r, pump, C, fmt, receiptLabel, hasBill, pumpOwedAmount, showPin = false, children }) {
  const rs = (n) => "₹" + (n || 0).toLocaleString("en-IN");
  const cash = r.cashAmount ?? 0;
  const diesel = r.confirmedAmount ?? r.dieselAmount ?? Math.max(0, (r.amount || 0) - cash);
  const total = pumpOwedAmount(r);
  const statusColor = r.status === "attached" ? (r.confirmedAmount != null ? C.green : "#d97706") : r.status === "confirmed" ? C.teal : r.status === "reconciled" ? C.purple : C.orange;
  const dslChg = r.originalDieselAmount != null && r.originalDieselAmount !== r.dieselAmount;
  const cshChg = r.originalCashAmount != null && r.originalCashAmount !== r.cashAmount;
  const murum = isMurumDiesel(r);
  // a murum fill never waits for an LR: the Murum module charges the owner, so the cement "not attached" warning does not apply
  const unattached = !murum && r.status === "confirmed" && !r.lrNo && !r.tripId;
  const small = { fontSize: 11, marginTop: 3 };
  return (
    <div style={{ background: C.card, borderRadius: 12, padding: "12px 14px", borderLeft: `3px solid ${statusColor}`, border: `1px solid ${C.border}`, display: "flex", flexDirection: "column", gap: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: 14 }}><span style={{ color: C.orange }}>#{r.indentNo}</span>{" · "}{r.truckNo}{murum && <span style={{ marginLeft: 6, background: C.teal + "22", color: C.teal, borderRadius: 6, padding: "1px 6px", fontSize: 11, fontWeight: 800 }}>⛏️ Murum</span>}</div>
          <div style={{ color: C.muted, fontSize: 12, marginTop: 2 }}>
            {r.date}{pump ? " · " + pump.name : ""}
            {(r.requestedBy || r.createdBy) && <span>{" · "}By: <b style={{ color: C.text }}>{r.requestedBy || r.createdBy}</b></span>}
          </div>
          <div style={{ color: C.muted, fontSize: 10.5, marginTop: 1 }}>
            Created {r.createdAt || "—"}
            {!hasBill(r) && <span style={{ color: C.red, fontWeight: 700 }}>{" · No bill"}</span>}
          </div>
        </div>
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          <div style={{ fontWeight: 800, fontSize: 16, color: statusColor }}>{fullTankPending(r) ? "FULL TANK" : fmt(total)}</div>
          <div style={{ fontSize: 10, fontWeight: 800, color: statusColor }}>{String(r.status || "").toUpperCase()}</div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 14, marginTop: 6, fontSize: 12, flexWrap: "wrap" }}>
        {fullTankPending(r)
          ? <div style={{ color: C.orange, fontWeight: 800 }}>⛽ {FULL_TANK_LABEL}</div>
          : <div><span style={{ color: C.muted }}>⛽ Diesel</span> <b>{rs(diesel)}</b>{r.fullTank && <span style={{ color: C.orange, fontWeight: 800, fontSize: 10 }}>{" "}(FULL TANK)</span>}</div>}
        <div><span style={{ color: C.muted }}>💵 Cash</span> <b>{rs(cash)}</b></div>
        {!fullTankPending(r) && <div><span style={{ color: C.muted }}>Total</span> <b style={{ color: C.teal }}>{rs(total)}</b></div>}
      </div>

      {r.status !== "open" && (
        <div style={{ marginTop: 6 }}>
          {r.lrNo
            ? <span style={{ color: C.green, fontSize: 12, fontWeight: 800 }}>✓ Attached · LR {r.lrNo}</span>
            : <span style={{ color: C.orange, fontSize: 12, fontWeight: 800 }}>⚠ No LR Attached</span>}
        </div>
      )}
      {r.receiptNo && <div style={{ ...small, color: C.text, fontWeight: 700 }}>🧾 Bill {receiptLabel(r.receiptNo, r.extractedNozzle)}</div>}
      {r.confirmedBy && <div style={{ ...small, color: C.text }}>Confirmed by: <b>{r.confirmedBy}</b></div>}
      {r.status === "open" && showPin && r.pin && (
        <div style={{ ...small, color: C.muted }}>Driver PIN: <b style={{ fontFamily: "monospace", fontSize: 15, color: C.teal, letterSpacing: 3 }}>{r.pin}</b></div>
      )}
      {(dslChg || cshChg) && (
        <div style={{ ...small, color: C.orange, fontWeight: 700 }}>
          {dslChg && <div>⛽ Diesel: {rs(r.originalDieselAmount)} → {rs(r.dieselAmount)}</div>}
          {cshChg && <div>💵 Cash: {rs(r.originalCashAmount)} → {rs(r.cashAmount)}</div>}
          {r.confirmedReason && <div style={{ color: C.muted, fontWeight: 400 }}>({r.confirmedReason})</div>}
        </div>
      )}
      {r.amountNote && <div style={{ ...small, color: C.orange }}>⚠ {r.amountNote}</div>}
      {(r.vehicleMismatch || r.pumpMismatch || r.dateMismatch) && <div style={{ ...small, color: C.red, fontWeight: 800 }}>⚠ Had Mismatch</div>}
      {r.status === "reconciled" && (
        <div style={{ ...small, color: C.purple, fontWeight: 700 }}>🔍 Reconciled via pump statement{r.reconciledAt ? ` · ${String(r.reconciledAt).slice(0, 10)}` : ""}</div>
      )}
      {r.status === "attached" && r.confirmedAmount == null && (
        <div style={{ ...small, color: "#d97706", fontWeight: 600 }}>⚠ Attached without pump confirmation</div>
      )}
      {unattached && isClosedNoLoan(r)
        ? <div style={{ marginTop: 5, background: C.blue + "14", border: `1px solid ${C.blue}66`, borderRadius: 8, padding: "6px 10px", color: C.blue, fontSize: 11, fontWeight: 700, lineHeight: 1.45 }}>
            ✓ Closed by owner{r.loanAddedBy ? ` (${r.loanAddedBy})` : ""} — no trip, no loan. Fuel was given and still counts for the pump.
          </div>
        : unattached && (r.loanAdded
        ? <div style={{ marginTop: 5, background: C.green + "14", border: `1px solid ${C.green}66`, borderRadius: 8, padding: "6px 10px", color: C.green, fontSize: 11, fontWeight: 700, lineHeight: 1.45 }}>
            ✓ Not attached to an LR on purpose — {rs(r.loanAddedAmount)} was added to the vehicle loan{r.loanAddedBy ? ` by ${r.loanAddedBy}` : ""}. Recovered.
          </div>
        : <div style={{ marginTop: 5, background: C.red + "11", border: `1px solid ${C.red}66`, borderRadius: 8, padding: "6px 10px", color: C.red, fontSize: 11, fontWeight: 700, lineHeight: 1.45 }}>
            ⚠ Diesel given but not attached to any LR yet — not recovered. See the “Not Attached” tab.
          </div>)}
      {!unattached && r.loanAdded && !isClosedNoLoan(r) && (
        <div style={{ marginTop: 5, color: C.orange, fontSize: 11, fontWeight: 700 }}>💰 {rs(r.loanAddedAmount)} added to vehicle loan{r.loanAddedBy ? ` by ${r.loanAddedBy}` : ""}</div>
      )}
      {r.ownerVerified && (
        <div style={{ ...small, color: C.green }}>✓ Checked by {r.ownerVerifiedBy || "—"}</div>
      )}
      {r.remark && <div style={{ ...small, color: C.text }}>📝 {r.remark}</div>}
      {children}
    </div>
  );
}

// Owner-only actions drawn under a card: add to the vehicle's loan (only while canLoan) and a remark box.
export function DieselOwnerTools({ r, C, fmt, pumpOwedAmount, canLoan, canClose, draft, setDraft, onSaveRemark, onAddLoan, onClose }) {
  const text = draft ?? r.remark ?? "";
  const dirty = text !== (r.remark || "");
  return (
    <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
      {canLoan && (
        <button onClick={onAddLoan}
          style={{ alignSelf: "flex-start", padding: "6px 12px", borderRadius: 8, border: `1.5px solid ${C.red}`, background: "transparent", color: C.red, fontWeight: 700, fontSize: 11, cursor: "pointer" }}>
          💰 Add {fmt(pumpOwedAmount(r))} to Vehicle Loan
        </button>
      )}
      {canClose && (
        <button onClick={onClose}
          style={{ alignSelf: "flex-start", padding: "6px 12px", borderRadius: 8, border: `1.5px solid ${C.blue}`, background: "transparent", color: C.blue, fontWeight: 700, fontSize: 11, cursor: "pointer" }}>
          {"✓ Close: no trip, no loan"}
        </button>
      )}
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <input value={text} placeholder="Add a remark…" onChange={(e) => setDraft(e.target.value)}
          style={{ flex: 1, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "5px 8px", fontSize: 11, color: C.text, outline: "none" }} />
        {dirty && (
          <button onClick={onSaveRemark}
            style={{ flexShrink: 0, padding: "5px 10px", borderRadius: 6, border: `1px solid ${C.blue}`, background: "transparent", color: C.blue, fontWeight: 700, fontSize: 11, cursor: "pointer" }}>
            💾 Save
          </button>
        )}
      </div>
    </div>
  );
}

// Shown right after a request is created (main Diesel screen and the fast /diesel page, so both look the same):
// vehicle number and amount highlighted, the request (indent) number, and the PIN for the driver.
export function DieselPinReveal({ r, C, fmt, onDismiss }) {
  const cash = r.cashAmount ?? 0;
  const diesel = r.dieselAmount ?? Math.max(0, (r.amount || 0) - cash);
  return (
    <div style={{ background: C.teal + "11", border: `2px solid ${C.teal}`, borderRadius: 12, padding: "16px", textAlign: "center" }}>
      <div style={{ fontWeight: 900, fontSize: 26, color: C.text, letterSpacing: 1 }}>{r.truckNo}</div>
      <div style={{ fontWeight: 800, fontSize: 20, color: C.orange, marginTop: 2 }}>{r.fullTank ? "⛽ FULL TANK" : fmt(r.amount)}</div>
      <div style={{ color: C.muted, fontSize: 12, marginTop: 2 }}>{r.fullTank ? "⛽ Diesel: amount entered when the pump confirms" : `⛽ Diesel ${fmt(diesel)}`} · 💵 Cash {fmt(cash)}</div>
      <div style={{ color: C.muted, fontSize: 11, margin: "10px 0 4px" }}>INDENT #{r.indentNo} · DRIVER PIN</div>
      <div style={{ fontFamily: "monospace", fontSize: 44, fontWeight: 800, color: C.teal, letterSpacing: 10 }}>{r.pin}</div>
      <div style={{ color: C.muted, fontSize: 11, marginTop: 8, lineHeight: 1.5 }}>
        Tell this PIN to the driver before he leaves.<br />
        Pump must enter this PIN to confirm diesel dispensed.
      </div>
      <div style={{ background: C.orange + "11", border: `1px solid ${C.orange}33`, borderRadius: 8, padding: "8px 10px", marginTop: 8, fontSize: 11, color: C.orange, textAlign: "left", lineHeight: 1.5 }}>
        {r.fullTank ? <>⚠ Full tank: the pump must enter the actual diesel amount to confirm. Cash {fmt(cash)} — verify before sharing PIN.</> : <>⚠ Verify Diesel {fmt(diesel)} and Cash {fmt(cash)} totals are correct before sharing PIN.<br />
        Once pump confirms with PIN, amounts are locked.</>}
      </div>
      {onDismiss && <button onClick={onDismiss} style={{ marginTop: 10, background: "none", border: `1.5px solid ${C.muted}`, color: C.muted, borderRadius: 8, padding: "6px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>Dismiss</button>}
    </div>
  );
}
