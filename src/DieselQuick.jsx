// /diesel — the fast diesel-request page. It does not load the app, its login screen's data, or any table: only the pumps,
// the typed vehicle, that vehicle's own requests and the next indent number. Same rules as the full screen
// (diesel_quick_logic.js); the request is saved with the same safe, retrying insert (DB.createDieselRequestSafe).
// Sign-in: uses the session the main app already stored on this phone.
import React, { useEffect, useRef, useState } from "react";
import { loadRuntimeConfig, RC, isPaymentDue } from "./runtime_config.js";
import { initSupabase, supabase } from "./supabase.js";
import { DB } from "./db.js";
import { startDiag } from "./form_diag.js";
import { createBlock } from "./diesel_create_guard.js";
import { C, fmt } from "./theme.js";
import { DieselReqCard, DieselPinReveal } from "./DieselReqCard.jsx";
import { receiptLabel } from "./bill_identity.js";
import { hasBill } from "./diesel_by_day.js";
import { pumpOwedAmount } from "./diesel_owed.js";
import { canRequestDiesel, loginFromRows, mapRequestRow, nextIndentFrom, pickPin, deductionWarning } from "./diesel_quick_logic.js";
import { validateCreate, createDieselPart } from "./diesel_full_tank.js";

const today = () => new Date().toISOString().split("T")[0];
const uid = () => Math.random().toString(36).slice(2, 9).toUpperCase();
const nowTs = () => new Date().toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" });
const inr = (n) => "₹" + (+n || 0).toLocaleString("en-IN");
const savedUser = () => { try { const s = localStorage.getItem("mye_user"); return s ? JSON.parse(s) : null; } catch { return null; } };

const page = { minHeight: "100vh", background: C.bg, color: C.text, fontFamily: "system-ui,-apple-system,sans-serif", padding: 14 };
const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: 14, maxWidth: 480, margin: "0 auto 12px" };
const lab = { fontSize: 11, fontWeight: 700, letterSpacing: 1, color: C.muted, marginBottom: 4, textTransform: "uppercase" };
const inp = { width: "100%", boxSizing: "border-box", background: C.bg, border: `1.5px solid ${C.border}`, borderRadius: 10, color: C.text, padding: "12px 12px", fontSize: 16, outline: "none" };

export default function DieselQuick() {
  const [boot, setBoot] = useState({ state: "loading", error: "" });
  const [pumps, setPumps] = useState([]);
  const [user, setUser] = useState(savedUser());
  const [lu, setLu] = useState(""), [lp, setLp] = useState(""), [lerr, setLerr] = useState(""), [lbusy, setLbusy] = useState(false);
  const [truck, setTruck] = useState("");
  const [diesel, setDiesel] = useState("");
  const [fullTank, setFullTank] = useState(false);
  const [material, setMaterial] = useState("");   // "" = cement, "murum"; the toggle shows only where the Murum feature is on
  const murumOn = RC.features?.murum === true;
  const [cash, setCash] = useState("");
  const [pumpId, setPumpId] = useState("");
  const [sugg, setSugg] = useState([]);
  const [veh, setVeh] = useState(null);        // vehicle row of the typed truck (loan / shortage warning)
  const [blockMsg, setBlockMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [done, setDone] = useState(null);      // { indentNo, pin, truckNo, amount }
  const inFlight = useRef(false);
  const form = useRef({ id: null, sig: "" });  // one filled form = one request, even if the reply is lost and it is tapped again
  const t0 = useRef(Date.now());

  const logFn = (action, detail) => DB.logActivity({ id: uid(), user: user?.username || "", role: user?.role || "", action, detail, time: nowTs() });
  const log = (a, d) => { try { const r = logFn(a, d); if (r && r.catch) r.catch(() => {}); } catch (_) {} };

  const start = async () => {
    setBoot({ state: "loading", error: "" });
    try {
      const ok = await loadRuntimeConfig({ skipScanCount: true });   // the scan counter is not needed here and can cost up to 3 s
      if (!ok || !RC.supabaseUrl || !RC.supabaseAnonKey) throw new Error("could not load this company's settings");
      if (isPaymentDue()) { setBoot({ state: "error", error: "This account's subscription payment is due. Open the main app." }); return; }
      initSupabase(RC.supabaseUrl, RC.supabaseAnonKey);
      const { data, error } = await supabase.from("mye_pumps").select("id,name").order("name");
      if (error) throw error;
      setPumps(data || []); setBoot({ state: "ok", error: "" });
    } catch (e) { setBoot({ state: "error", error: String(e?.message || e) }); }
  };
  useEffect(() => {
    document.title = "Diesel Request";
    let l = document.querySelector("link[rel='manifest']"); if (!l) { l = document.createElement("link"); l.rel = "manifest"; document.head.appendChild(l); } l.href = "/diesel-manifest.json";
    start();
  }, []);

  // Suggestions + the typed vehicle's own row, straight from the database (a few rows, not the whole fleet).
  useEffect(() => {
    if (boot.state !== "ok") return;
    const q = truck.trim().toUpperCase().replace(/\s+/g, "");
    setVeh(null); setBlockMsg("");
    if (q.length < 3) { setSugg([]); return; }
    const h = setTimeout(async () => {
      try {
        const { data } = await supabase.from("mye_vehicles").select("truck_no,owner_name,driver_name").ilike("truck_no", `%${q}%`).limit(6);
        setSugg((data || []).filter((v) => v.truck_no !== q));
        if (q.length >= 6) {
          const [{ data: v }, { data: rq }] = await Promise.all([
            supabase.from("mye_vehicles").select("loan,loan_recovered,shortage_owed,shortage_recovered,deduct_per_trip,shortage_deduct_per_trip").eq("truck_no", q).limit(1),
            supabase.from("mye_diesel_requests").select("*").eq("truck_no", q).limit(200),
          ]);
          setVeh(v && v[0] || null);
          const b = createBlock((rq || []).map(mapRequestRow), q, material);
          setBlockMsg(b ? `Blocked: ${b.kind} Indent #${b.indentNo} exists for ${q}. ${b.message}` : "");
        }
      } catch (_) { /* suggestions are optional */ }
    }, 300);
    return () => clearTimeout(h);
  }, [truck, boot.state, material]);

  const submit = async () => {
    if (inFlight.current) return;
    const dg = startDiag("Diesel request (fast page)", logFn);
    const stop = (m) => { dg.blocked(m); alert(m); };
    const v = validateCreate({ truck, mode: fullTank ? "full" : "amount", diesel, cash, pumpId });
    if (v) return stop(v);
    if (!canRequestDiesel(user)) return stop("You are not allowed to create diesel requests.");
    inFlight.current = true; setBusy(true); setSlow(false);
    const slowT = setTimeout(() => setSlow(true), 8000);
    try {
      const tn = truck.trim().toUpperCase().replace(/\s+/g, "");
      const dieselComp = createDieselPart(fullTank ? "full" : "amount", diesel), cashComp = +cash;
      // This vehicle's own requests + the highest indent number: two tiny queries, in parallel.
      const [rq, hi] = await Promise.all([
        supabase.from("mye_diesel_requests").select("*").eq("truck_no", tn).limit(200),
        supabase.from("mye_diesel_requests").select("indent_no").lt("indent_no", 10000).order("indent_no", { ascending: false }).limit(1),
      ]);
      if (rq.error || hi.error) { const m = "Could not check existing requests: " + (rq.error || hi.error).message + ". Nothing was saved — check the network and tap again."; dg.failed(m); alert(m); return; }
      const mine = (rq.data || []).map(mapRequestRow);
      const blk = createBlock(mine, tn, material);   // one vehicle, one request at a time: confirmed or open blocks a new one
      if (blk) { stop(`Blocked: ${blk.kind} Indent #${blk.indentNo} exists for ${tn}\n\n${blk.message}`); return; }
      const pin = pickPin(mine, tn);
      const sig = [tn, dieselComp, cashComp, pumpId, fullTank ? "FT" : "", material].join("|");
      if (!form.current.id || form.current.sig !== sig) form.current = { id: uid(), sig };
      const build = (indentNo) => ({ id: form.current.id, indentNo, truckNo: tn, pumpId, amount: dieselComp + cashComp, dieselAmount: dieselComp, cashAmount: cashComp, ...(fullTank ? { fullTank: true } : {}), ...(murumOn && material === "murum" ? { material: "murum" } : {}),
        date: today(), pin, status: "open", requestedBy: user.username, createdBy: user.username, createdAt: nowTs() });
      const res = await DB.createDieselRequestSafe(build, nextIndentFrom(hi.data));
      if (!res.success) { dg.failed(res.error || "unknown error"); alert("Could not create diesel request: " + res.error); return; }
      form.current = { id: null, sig: "" };
      const req = res.record;
      dg.done(`Indent #${req.indentNo}${res.attempts > 1 ? ` · ${res.attempts} tries` : ""}${res.alreadySaved ? " · already saved" : ""}`);
      log("DIESEL REQUEST", `Indent #${req.indentNo} · ${req.truckNo} · ${fullTank ? "FULL TANK" : "₹" + req.amount} (⛽${fullTank ? "full" : "₹" + dieselComp} 💵₹${cashComp}) · fast page`);
      // A vehicle the system does not know yet is added (same as the full screen).
      if (!(veh)) {
        try {
          const { data: ex } = await supabase.from("mye_vehicles").select("id").eq("truck_no", tn).limit(1);
          if (!ex || ex.length === 0) {
            await DB.saveVehicle({ id: uid(), truckNo: tn, ownerName: "", phone: "", driverName: "", driverPhone: "", driverLicense: "", accountNo: "", ifsc: "", loan: 0, loanRecovered: 0, deductPerTrip: 0, tafalExempt: false, shortageOwed: 0, shortageRecovered: 0, loanTxns: [], shortageTxns: [], createdBy: user.username });
            log("AUTO-CREATE VEHICLE", `${tn} (from diesel indent)`);
          }
        } catch (_) { /* the request itself is saved; the vehicle can be added later */ }
      }
      setDone(req);
      setTruck(""); setDiesel(""); setFullTank(false); setMaterial(""); setCash(""); setPumpId(""); setVeh(null);
    } catch (e) {
      dg.failed("Error in the app: " + (e?.message || e));
      alert("The request was NOT confirmed as saved: " + (e?.message || e) + "\n\nIt may or may not have been saved. Tap again — the same form will not create a second request.");
    } finally { clearTimeout(slowT); inFlight.current = false; setBusy(false); setSlow(false); }
  };

  if (boot.state === "loading") return <div style={page}><div style={card}>Loading…</div></div>;
  if (boot.state === "error") return <div style={page}><div style={card}><b style={{ color: C.red }}>Could not start</b><div style={{ margin: "8px 0", fontSize: 14 }}>{boot.error}</div><button onClick={start} style={{ ...inp, background: C.blue, color: "#fff", border: "none", fontWeight: 700 }}>Try again</button></div></div>;

  const signIn = async () => {
    const un = lu.trim();
    if (!un || !lp) { setLerr("Enter username and PIN."); return; }
    setLbusy(true); setLerr("");
    try {
      const { data, error } = await supabase.from("mye_users").select("*").ilike("username", un);
      if (error) throw new Error(error.message);
      const r = loginFromRows(data, lp);
      if (r.error) { setLerr(r.error); return; }
      try { localStorage.setItem("mye_user", JSON.stringify(r.user)); } catch (_) {}   // same key as the main app: signed in there too
      setUser(r.user);
      try { DB.logActivity({ id: uid(), user: r.user.username, role: r.user.role, action: "LOGIN", detail: `${r.user.name} signed in (diesel page)`, time: nowTs() }); } catch (_) {}
    } catch (e) { setLerr("Cannot reach database. Check internet connection. (" + (e?.message || e) + ")"); }
    finally { setLbusy(false); }
  };
  if (!user) return (
    <div style={page}><div style={card}>
      <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 4 }}>⛽ Diesel Request</div>
      <div style={{ fontSize: 12, color: C.muted, marginBottom: 12 }}>{RC.companyName || ""} · sign in</div>
      <div style={lab}>Username</div>
      <input value={lu} onChange={(e) => setLu(e.target.value)} autoCapitalize="none" autoCorrect="off" style={{ ...inp, marginBottom: 10 }} />
      <div style={lab}>PIN</div>
      <input value={lp} onChange={(e) => setLp(e.target.value)} type="password" inputMode="numeric" onKeyDown={(e) => { if (e.key === "Enter") signIn(); }} style={{ ...inp, marginBottom: 10 }} />
      {lerr && <div style={{ color: C.red, fontWeight: 700, fontSize: 13, marginBottom: 10 }}>{lerr}</div>}
      <button onClick={signIn} disabled={lbusy} style={{ ...inp, background: lbusy ? C.muted : C.teal, color: "#fff", border: "none", fontWeight: 800 }}>{lbusy ? "Signing in…" : "Sign in"}</button>
      <a href="/" style={{ color: C.blue, display: "inline-block", marginTop: 12, fontSize: 13 }}>main app →</a>
    </div></div>
  );

  if (!canRequestDiesel(user)) return <div style={page}><div style={card}><b>Not allowed.</b><div style={{ marginTop: 8, color: C.muted, fontSize: 14 }}>Your login cannot create diesel requests.</div></div></div>;
  const w = deductionWarning(veh);
  const total = (fullTank ? 0 : (+diesel || 0)) + (+cash || 0);
  return (
    <div style={page}>
      <div style={{ ...card, background: "transparent", padding: "0 2px" }}>
        <div style={{ fontSize: 20, fontWeight: 800 }}>⛽ Diesel Request</div>
        <div style={{ fontSize: 12, color: C.muted }}>{RC.companyName || ""} · {user.username} · <a href="/" style={{ color: C.blue }}>main app</a></div>
      </div>
      {done && (
        <div style={{ maxWidth: 480, margin: "0 auto 12px", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ color: C.green, fontWeight: 800, textAlign: "center" }}>✅ Request created</div>
          <DieselPinReveal r={done} C={C} fmt={fmt} />
          <DieselReqCard r={done} pump={pumps.find((p) => p.id === done.pumpId)} C={C} fmt={fmt} receiptLabel={receiptLabel} hasBill={hasBill} pumpOwedAmount={pumpOwedAmount} showPin />
          <button onClick={() => setDone(null)} style={{ ...inp, background: C.teal, color: "#fff", border: "none", fontWeight: 800 }}>New request</button>
        </div>
      )}
      {!done && (
        <div style={card}>
          <div style={lab}>Truck number</div>
          <input value={truck} onChange={(e) => setTruck(e.target.value.toUpperCase())} placeholder="e.g. KA32B1234" autoCapitalize="characters" autoComplete="off" style={inp} />
          {sugg.length > 0 && <div style={{ marginTop: 6, display: "flex", flexWrap: "wrap", gap: 6 }}>{sugg.map((s) => <button key={s.truck_no} onClick={() => setTruck(s.truck_no)} style={{ background: C.card2, color: C.text, border: `1px solid ${C.border}`, borderRadius: 16, padding: "6px 10px", fontSize: 13 }}>{s.truck_no}{s.owner_name ? " · " + s.owner_name : ""}</button>)}</div>}
          {blockMsg && <div style={{ marginTop: 8, background: C.red + "14", border: `1px solid ${C.red}`, color: C.red, borderRadius: 8, padding: 10, fontSize: 13, fontWeight: 700 }}>{blockMsg}</div>}
          {murumOn && (
            <div style={{ display: "flex", gap: 6, marginTop: 12 }} data-testid="quick-material">
              {[["", "🏗️ Cement"], ["murum", "⛏️ Murum"]].map(([v, l]) => (
                <button key={v || "cement"} type="button" onClick={() => setMaterial(v)} style={{ flex: 1, padding: "9px 4px", fontSize: 13, fontWeight: 800, borderRadius: 10, border: `2px solid ${material === v ? C.teal : C.border}`, background: material === v ? C.teal + "22" : "transparent", color: material === v ? C.teal : C.muted }}>{l}</button>
              ))}
            </div>
          )}
          <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
            <div style={{ flex: 1 }}>
              <div style={{ display: "flex", gap: 4, marginBottom: 4 }}>
                {[[false, "Enter amount"], [true, "Full tank"]].map(([ft, lbl]) => (
                  <button key={lbl} type="button" onClick={() => setFullTank(ft)} style={{ flex: 1, padding: "7px 4px", fontSize: 12, fontWeight: 800, borderRadius: 8, border: `1.5px solid ${fullTank === ft ? C.orange : C.border}`, background: fullTank === ft ? C.orange + "1a" : C.bg, color: fullTank === ft ? C.orange : C.muted }}>{lbl}</button>
                ))}
              </div>
              {fullTank
                ? <div style={{ border: `1.5px solid ${C.orange}`, background: C.orange + "11", borderRadius: 10, padding: "10px 12px", fontWeight: 800, color: C.orange, fontSize: 15 }}>⛽ FULL TANK<div style={{ fontSize: 10, fontWeight: 600, color: C.muted }}>amount is entered when the pump confirms</div></div>
                : <><div style={lab}>⛽ Diesel ₹ *</div><input type="number" inputMode="numeric" value={diesel} onChange={(e) => setDiesel(e.target.value)} placeholder="Required" style={inp} /></>}
            </div>
            <div style={{ flex: 1 }}><div style={lab}>💵 Cash ₹ *</div><input type="number" inputMode="numeric" value={cash} onChange={(e) => setCash(e.target.value)} placeholder="0 if none" style={inp} /></div>
          </div>
          {total > 0 && <div style={{ marginTop: 8, color: C.teal, fontWeight: 700 }}>Total: {inr(total)}</div>}
          {w && (
            <div style={{ marginTop: 10, background: "#fef3c7", color: "#78350f", borderRadius: 10, padding: 10, fontSize: 13 }}>
              <b>⚠ Vehicle has outstanding deductions</b>
              {w.loanBal > 0 && <div>🏦 Loan: {inr(w.loanBal)}{w.loanDeduct > 0 ? ` (${inr(w.loanDeduct)} per trip)` : ""}</div>}
              {w.shortageBal > 0 && <div>📉 Shortage: {inr(w.shortageBal)}{w.shortageDeduct > 0 ? ` (${inr(w.shortageDeduct)} per trip)` : ""}</div>}
            </div>
          )}
          <div style={{ ...lab, marginTop: 12 }}>⛽ Petrol pump *</div>
          <select value={pumpId} onChange={(e) => setPumpId(e.target.value)} style={inp}>
            <option value="">— Select pump (required) —</option>
            {pumps.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button onClick={submit} disabled={busy || !!blockMsg} style={{ ...inp, marginTop: 16, background: busy || blockMsg ? C.muted : C.orange, color: "#fff", border: "none", fontWeight: 800, fontSize: 17 }}>
            {busy ? "Saving…" : "Generate request"}
          </button>
          {slow && <div style={{ marginTop: 8, fontSize: 13, color: C.orange }}>Slow network — still saving. Please wait; do not close this page. Tapping again will not create a second request.</div>}
        </div>
      )}
    </div>
  );
}
