// ─── Murum.jsx — Murum module screens (road-material supply) ─────────────────
// Money rules live in murum_logic.js, Setup checks in murum_setup.js (both tested), storage in db.js (MurumDB).
// App.jsx hands over its own theme + components through the `ui` prop, exactly as it does for Husk.
// This step: the module shell, Setup (company, contract, sources, payees, owners, vehicles, rates) and the Change log.
import React, { useState, useEffect, useCallback, useMemo } from "react";
import { MurumDB } from "./db.js";
import { RATE_KINDS, vehicleLedger, ownerSummary, payeeLedger, companyLedger, progress } from "./murum_logic.js";
import * as S from "./murum_setup.js";
import * as T from "./murum_trips.js";
import * as PM from "./murum_payments.js";
import { fillRows, buildLinks, unlinkRows } from "./murum_attach.js";
import { dieselByTrip, dieselChargeDate } from "./murum_logic.js";
import { num } from "./husk_logic.js";
import { setHuskUI, ui, Card, Muted, Empty, Warn, DateInput, fmtDay, fmtTons, money, BTable, SummaryBoxes } from "./husk_ui.jsx";

const nm = (list, id) => (list.find(x => x.id === id) || {}).name || "—";
const opt = (list, all, label = x => x.name) => [{ v: "", l: all || "All" }, ...list.map(x => ({ v: x.id, l: label(x) }))];

function useMurumData() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try { setData(await MurumDB.loadAll()); setErr(""); } catch (e) { setErr(e.message || String(e)); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 45000); return () => clearInterval(t); }, [load]);
  return [data, load, err];
}

// ── Generic form sheet (a failed save is shown, the sheet stays open) ────────
function FormSheet({ title, fields, init, onSave, onClose, validate, hint, header, extra, saveLabel = "Save" }) {
  const { Btn, Sheet, Field } = ui();
  const [v, setV] = useState(init);
  const [busy, setBusy] = useState(false);
  const [saveErr, setSaveErr] = useState("");
  const set = k => val => setV(p => ({ ...p, [k]: val }));
  const fl = typeof fields === "function" ? fields(v) : fields;
  const err = validate ? validate(v) : "";
  const go = async () => {
    if (err || busy) return;
    setBusy(true); setSaveErr("");
    try { await onSave(v); onClose(); } catch (e) { setSaveErr("Could not save: " + (e.message || e)); setBusy(false); }
  };
  return (
    <Sheet title={title} onClose={onClose}>
      {header && <div style={{ marginBottom: 12 }}>{header(v, setV)}</div>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
        {fl.map(f => f.type === "date"
          ? <DateInput key={f.k} label={f.label} value={v[f.k]} onChange={set(f.k)} half={f.half} />
          : <Field key={f.k} label={f.label} value={v[f.k] ?? ""} onChange={set(f.k)} type={f.type || "text"} opts={f.opts} half={f.half} placeholder={f.placeholder} note={f.note} />)}
      </div>
      {extra && <div style={{ marginTop: 12 }}>{extra(v, setV)}</div>}
      {hint && <div style={{ marginTop: 12 }}>{hint(v)}</div>}
      {err && <div style={{ marginTop: 10 }}><Warn>{err}</Warn></div>}
      {saveErr && <div style={{ marginTop: 10 }}><Warn color={ui().C.red}>{saveErr}</Warn></div>}
      <div style={{ marginTop: 16 }}><Btn full onClick={go} disabled={!!err || busy} loading={busy}>{saveLabel}</Btn></div>
    </Sheet>
  );
}

// ═════════════════════════════════ MAIN ═════════════════════════════════════
export default function MurumMod({ user, log, ui: uiBag }) {
  setHuskUI(uiBag);
  const { C, PillBar, nowTs, uid } = uiBag;
  const [data, load, err] = useMurumData();
  const [tab, setTab] = useState("entries");
  const roles = (user.role || "").split(",").map(s => s.trim());
  const P = { manage: uiBag.can("murum_manage"), admin: roles.includes("owner") };
  const h = useMemo(() => ({
    data, load, user, P, log,
    meta: () => ({ createdBy: user.name, createdAt: nowTs(), ts: Date.now() }),
    change: (tableName, recordId, action, before, after) => ({ id: uid(), ts: Date.now(), at: nowTs(), by: user.name, tableName, recordId, action, before, after }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [data, user, P.manage, P.admin]);

  if (!data) return (
    <div style={{ padding: 30, textAlign: "center", color: C.muted }}>
      {err ? <Warn color={C.red}>Could not load Murum data: {err}</Warn> : "Loading Murum…"}
    </div>
  );

  const tabs = [
    ...(P.manage ? [{ id: "entries", label: "Trips", color: C.accent }, { id: "payments", label: "Payments", color: C.purple }, { id: "ledgers", label: "Ledgers", color: C.green }, { id: "setup", label: "Setup", color: C.blue }] : []),
    ...(P.admin ? [{ id: "log", label: "Change log", color: C.muted }] : []),
  ];
  const active = tabs.some(t => t.id === tab) ? tab : (tabs[0] || {}).id;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ fontWeight: 900, fontSize: 18, color: C.text }}>⛏️ Murum</div>
        <div style={{ fontSize: 11, color: C.muted }}>{user.name}</div>
      </div>
      {data.missing.length > 0 && (
        <Warn color={C.red}>Murum tables are not created in this database yet ({data.missing.length} missing). Nothing can be saved until the Murum SQL is run.</Warn>
      )}
      {err && <Warn color={C.red}>Could not refresh Murum data: {err}. What you see may be out of date.</Warn>}
      {tabs.length > 1 && <PillBar items={tabs} active={active} onSelect={setTab} />}
      {active === "entries" && P.manage && <EntriesTab h={h} />}
      {active === "payments" && P.manage && <PaymentsTab h={h} />}
      {active === "ledgers" && P.manage && <LedgersTab h={h} />}
      {active === "setup" && P.manage && <SetupTab h={h} />}
      {active === "log" && P.admin && <LogTab h={h} />}
      {!active && <Empty>You do not have access to any Murum screen.</Empty>}
    </div>
  );
}

// ═════════════════════════════════ TRIPS ════════════════════════════════════
function EntriesTab({ h }) {
  const { C, Btn, Field, fmt, today, uid, nowTs } = ui();
  const { data: D, user, P } = h;
  const [fromD, setFromD] = useState(""); const [toD, setToD] = useState(""); const [veh, setVeh] = useState("");
  const [form, setForm] = useState(null);
  const close = () => setForm(null);
  const activeContracts = D.contracts.filter(c => c.active);
  const nameOwner = id => nm(D.owners, id);
  const pinned = {};
  for (const a of D.paymentAllocs) pinned[a.tripId] = (pinned[a.tripId] || 0) + a.amount;

  const trips = D.trips.filter(t => (!fromD || t.entryDate >= fromD) && (!toD || t.entryDate <= toD) && (!veh || t.vehicleId === veh))
    .sort((a, b) => (b.entryDate || "").localeCompare(a.entryDate || "") || b.ts - a.ts);
  const flagged = D.trips.filter(t => t.ratesMissing);
  // diesel fills (confirmed on the Diesel screen with material Murum) and the trips they are attached to
  const [showAllFills, setShowAllFills] = useState(false);
  const fills = fillRows(D.dieselRequests, D.trips, D.dieselTrips);
  const shareByTrip = dieselByTrip(fills);
  const fillOfTrip = {};
  for (const f of fills) for (const x of f.rows) (fillOfTrip[x.tripId] = fillOfTrip[x.tripId] || []).push(f.request.indentNo);
  const vehTruck = ((D.vehicles.find(v => v.id === veh)) || {}).truckNo;
  const normT = x => String(x || "").replace(/\s+/g, "").toUpperCase();
  const shownFills = fills.filter(f => !vehTruck || normT(f.request.truckNo) === normT(vehTruck))
    .sort((a, b) => (b.unattached > 0) - (a.unattached > 0) || (b.request.ts || 0) - (a.request.ts || 0));
  const reprice = T.repriceTrips(D.trips, D.rates, D.sources);

  const tripCtx = (id, extra = {}) => ({ contracts: D.contracts, sources: D.sources, vehicles: D.vehicles, vehicleOwners: D.vehicleOwners, rates: D.rates, trips: D.trips, today: today(), id,
    meta: { enteredBy: user.name, enteredAt: nowTs(), ts: Date.now() }, ...extra });

  const AddForm = () => {
    const c0 = activeContracts[0] || {};
    return <FormSheet title="Add trip" onClose={close} saveLabel="Save trip"
      init={{ entryDate: today(), contractId: c0.id || "", sourceId: (D.sources.filter(s => s.active)[0] || {}).id || "", vehicleId: "", tons: "", slipNo: "", note: "" }}
      fields={[
        { k: "entryDate", label: "Trip date", type: "date", half: true },
        { k: "contractId", label: "Contract", opts: opt(activeContracts, "Select", c => `${c.name} · ${nm(D.companies, c.companyId)}`), half: true },
        { k: "sourceId", label: "Source", opts: opt(D.sources.filter(s => s.active), "Select"), half: true },
        { k: "vehicleId", label: "Vehicle", opts: opt(D.vehicles, "Select", v => `${v.truckNo} · ${nameOwner(v.ownerId)}`), half: true },
        { k: "tons", label: "Tons delivered (destination weighment)", type: "number", half: true },
        { k: "slipNo", label: "Weighbridge slip no. (optional)", half: true },
        { k: "note", label: "Note (optional)" }]}
      hint={v => {
        const r = T.buildTrip(v, tripCtx("preview"));
        if (r.error || !r.trip) return null;
        const x = r.trip;
        return (<div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <Muted>Owner {fmt(x.ownerAmount)} ({fmt(x.ownerRate)}/t) · Company {fmt(x.companyAmount)} ({fmt(x.companyRate)}/t)</Muted>
          <Muted>Material {fmt(x.materialAmount)} · Loading {fmt(x.loadingAmount)} · Royalty {fmt(x.royaltyAmount)}</Muted>
          {x.ratesMissing && <Warn>Rate not set for: {x.ratesMissing.split(",").join(", ")}. The trip will be saved with ₹0 for these and flagged; use Re-price once the rate is set.</Warn>}
          {r.warnings.map((w, i) => <Warn key={i}>{w}</Warn>)}
        </div>);
      }}
      validate={v => T.buildTrip(v, tripCtx("preview")).error || ""}
      onSave={async v => {
        const r = T.buildTrip(v, tripCtx(uid()));
        if (r.error) throw new Error(r.error);
        await MurumDB.save("trips", r.trip);
        await h.load();
      }} />;
  };

  const EditForm = ({ t }) => (
    <FormSheet title={`Correct trip · ${t.truckNo}`} onClose={close}
      init={{ tons: String(t.tons), slipNo: t.slipNo, note: t.note }}
      fields={[{ k: "tons", label: "Tons delivered", type: "number", half: true }, { k: "slipNo", label: "Slip no.", half: true }, { k: "note", label: "Note" }]}
      hint={v => { const y = T.retons(t, v.tons); return y ? <Muted>New owner amount {fmt(y.ownerAmount)} · company {fmt(y.companyAmount)} (this trip's saved rates: owner {fmt(t.ownerRate)}/t, company {fmt(t.companyRate)}/t)</Muted> : null; }}
      validate={v => !T.retons(t, v.tons) ? "Enter the tons (above zero)." : T.slipProblem(D.trips, t.contractId, v.slipNo, t.id)}
      onSave={async v => {
        const y = T.retons(t, v.tons);
        const next = { ...y, slipNo: v.slipNo.trim(), note: v.note.trim(), editedBy: user.name, editedAt: nowTs() };
        await MurumDB.save("trips", next);
        await MurumDB.save("changelog", h.change("mye_murum_trips", t.id, "edit", { tons: t.tons, ownerAmount: t.ownerAmount, companyAmount: t.companyAmount }, { tons: next.tons, ownerAmount: next.ownerAmount, companyAmount: next.companyAmount }));
        await h.load();
      }} />
  );

  const RepriceForm = () => (
    <FormSheet title="Re-price flagged trips" onClose={close} init={{}} fields={[]} saveLabel={`Re-price ${reprice.updated.length} trip(s)`}
      hint={() => (<div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <Muted>Only trips flagged "rate not set" are changed, each with the rate in force on its own date and source. Other trips and rates already saved are not touched.</Muted>
        <Muted>{reprice.updated.length} trip(s) will get a rate now{reprice.stillMissing.length ? `; ${reprice.stillMissing.length} still have no rate for their date` : ""}.</Muted>
      </div>)}
      validate={() => reprice.updated.length ? "" : "No flagged trip can be priced yet. Set the missing rate in Setup → Rates (and the payee in Sources) first."}
      onSave={async () => {
        await MurumDB.saveMany("trips", reprice.updated.map(x => ({ ...x, editedBy: user.name, editedAt: nowTs() })));
        await MurumDB.save("changelog", h.change("mye_murum_trips", "reprice", "reprice", { trips: reprice.updated.length }, { tripIds: reprice.updated.map(x => x.id).join(",") }));
        await h.load();
      }} />
  );

  const remove = async t => {
    const why = T.deleteProblem(t, { allocs: D.paymentAllocs, links: D.dieselTrips });
    if (why) { alert(why); return; }
    if (!window.confirm(`Delete the ${fmtDay(t.entryDate)} trip of ${t.truckNo} (${fmtTons(t.tons)})? This cannot be undone.`)) return;
    try {
      await MurumDB.save("changelog", h.change("mye_murum_trips", t.id, "delete", t, null));
      await MurumDB.remove("trips", t.id);
      await h.load();
    } catch (e) { alert("Could not delete: " + (e.message || e)); }
  };

  const dieselDay = r => dieselChargeDate(r);
  const detach = async f => {
    if (!window.confirm(`Remove every trip from diesel fill #${f.request.indentNo} (${f.request.truckNo}, ${fmt(f.cap)})? The vehicle's balance does not change.`)) return;
    try {
      const gone = unlinkRows(D.dieselTrips, { requestId: f.requestId });
      await MurumDB.save("changelog", h.change("mye_murum_diesel_trips", f.requestId, "detach", { tripIds: gone.map(l => l.tripId).join(",") }, null));
      for (const l of gone) await MurumDB.remove("dieselTrips", l.id);
      await h.load();
    } catch (e) { alert("Could not detach: " + (e.message || e)); }
  };
  const AttachForm = ({ fill }) => {
    const f = fills.find(x => x.requestId === fill);
    if (!f) return null;
    const pick = v => Object.keys(v.ids).filter(id => v.ids[id]);
    const plan = v => buildLinks(f.request, pick(v), D.trips, D.dieselTrips, { by: user.name, ts: Date.now(), newId: () => "preview" });
    return <FormSheet title={`Attach diesel #${f.request.indentNo} · ${f.request.truckNo}`} onClose={close} saveLabel="Attach to chosen trips"
      init={{ ids: {} }} fields={[]}
      header={(v, setV) => (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <Muted>Fill {fmt(f.cap)}. It is split between the attached trips by tons, so the shares always add up to exactly this fill.</Muted>
          {[...f.candidates].sort((a, b) => (b.entryDate || "").localeCompare(a.entryDate || "")).map(t => (
            <label key={t.id} style={{ display: "flex", gap: 8, alignItems: "center", color: C.text, fontSize: 13 }}>
              <input type="checkbox" checked={!!v.ids[t.id]} onChange={() => setV(p => ({ ...p, ids: { ...p.ids, [t.id]: !p.ids[t.id] } }))} />
              {fmtDay(t.entryDate)} · {fmtTons(t.tons)}{t.slipNo ? " · slip " + t.slipNo : ""}
            </label>
          ))}
        </div>)}
      hint={v => {
        const ids = pick(v); if (!ids.length) return null;
        const all = [...D.dieselTrips, ...ids.map(id => ({ requestId: f.requestId, tripId: id }))];
        const now = fillRows([f.request], D.trips, all)[0];
        return <Muted>After attaching: {now.rows.map(x => `${fmt(x.amount)} on ${fmtTons(x.tons)}`).join(" · ")}</Muted>;
      }}
      validate={v => (pick(v).length ? plan(v).error : "Choose at least one trip.")}
      onSave={async v => {
        const r = buildLinks(f.request, pick(v), D.trips, D.dieselTrips, { by: user.name, ts: Date.now(), newId: uid });
        if (r.error) throw new Error(r.error);
        await MurumDB.saveMany("dieselTrips", r.links);
        await MurumDB.save("changelog", h.change("mye_murum_diesel_trips", f.requestId, "attach", null, { tripIds: r.links.map(l => l.tripId).join(",") }));
        await h.load();
      }} />;
  };

  const byDay = [];
  for (const t of trips) {
    const last = byDay[byDay.length - 1];
    if (last && last.date === t.entryDate) last.items.push(t); else byDay.push({ date: t.entryDate, items: [t] });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {D.contracts.filter(c => c.active).map(c => {
        const p = progress(D.trips.filter(t => t.contractId === c.id), c.totalTons);
        return (
          <Card key={c.id}>
            <div style={{ display: "flex", justifyContent: "space-between" }}><div style={{ fontWeight: 800, color: C.text }}>{c.name}</div><Muted>{p.percent}%</Muted></div>
            <div style={{ height: 8, background: C.card2, borderRadius: 4, margin: "6px 0", overflow: "hidden" }}><div style={{ width: Math.min(100, p.percent) + "%", height: "100%", background: C.green }} /></div>
            <Muted>{fmtTons(p.done)} delivered of {fmtTons(c.totalTons)} · {fmtTons(p.remaining)} to go</Muted>
          </Card>
        );
      })}
      <Btn full onClick={() => setForm({ kind: "add" })} disabled={!activeContracts.length || !D.vehicles.length || !D.sources.length}>＋ Add trip</Btn>
      {(!activeContracts.length || !D.vehicles.length || !D.sources.length) && <Muted>Before adding trips, set up a contract, a source and a vehicle (Setup).</Muted>}
      {flagged.length > 0 && (
        <Warn>{flagged.length} trip(s) were saved without a rate ({[...new Set(flagged.flatMap(t => t.ratesMissing.split(",")))].join(", ")}). Their amounts are ₹0 for that rate until it is set.
          {P.admin && <span> <Btn sm onClick={() => setForm({ kind: "reprice" })}>Re-price</Btn></span>}</Warn>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <DateInput label="From" value={fromD} onChange={setFromD} half />
        <DateInput label="To" value={toD} onChange={setToD} half />
        <Field label="Vehicle" value={veh} onChange={setVeh} opts={opt(D.vehicles, "All vehicles", v => v.truckNo)} />
      </div>
      {shownFills.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }} data-testid="murum-fills">
          <div style={{ fontWeight: 800, color: C.muted, fontSize: 12 }}>⛽ Diesel fills · {shownFills.length} · the whole fill is already deducted on the vehicle's ledger; attaching only shows each trip's share</div>
          {shownFills.slice(0, showAllFills ? shownFills.length : 8).map(f => (
            <Card key={f.requestId}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 800, color: C.text }}>#{f.request.indentNo} · {f.request.truckNo} · {fmt(f.cap)}</div>
                  <Muted>Confirmed {fmtDay(dieselDay(f.request))}{f.request.cashAmount > 0 ? ` · diesel ${fmt(f.cap - f.request.cashAmount)} + cash ${fmt(f.request.cashAmount)}` : ""}</Muted>
                  {f.rows.length === 0
                    ? <Muted>Not attached to any trip yet.</Muted>
                    : <Muted>On {f.rows.length} trip(s), {fmtTons(f.attachedTons)}: {f.rows.map(x => `${fmt(x.amount)} (${fmtTons(x.tons)})`).join(" · ")}</Muted>}
                  {f.unattached > 0 && f.rows.length > 0 && <div style={{ color: C.red, fontSize: 11, fontWeight: 700 }}>Not on any trip: {fmt(f.unattached)}</div>}
                </div>
                {P.manage && <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <Btn sm onClick={() => setForm({ kind: "attach", fill: f.requestId })} disabled={!f.candidates.length}>Attach trips</Btn>
                  {f.rows.length > 0 && <Btn sm outline onClick={() => detach(f)}>Detach</Btn>}
                </div>}
              </div>
            </Card>
          ))}
          {shownFills.length > 8 && <Btn outline onClick={() => setShowAllFills(x => !x)}>{showAllFills ? "Show fewer" : `Show all ${shownFills.length}`}</Btn>}
        </div>
      )}
      {!trips.length && <Empty>No trips for this filter.</Empty>}
      {byDay.map(d => (
        <div key={d.date} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontWeight: 800, color: C.muted, fontSize: 12 }}>{fmtDay(d.date)} · {d.items.length} trip(s) · {fmtTons(d.items.reduce((s, t) => s + t.tons, 0))}</div>
          {d.items.map(t => (
            <Card key={t.id}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 800, color: C.text }}>{t.truckNo} · {fmtTons(t.tons)}</div>
                  <Muted>{nm(D.sources, t.sourceId)} · {nameOwner(t.ownerId)}{t.slipNo ? " · slip " + t.slipNo : ""}</Muted>
                  <Muted>Owner {fmt(t.ownerAmount)} · Company {fmt(t.companyAmount)}</Muted>
                  {t.ratesMissing && <div style={{ color: C.red, fontSize: 11, fontWeight: 700 }}>Rate not set: {t.ratesMissing.split(",").join(", ")}</div>}
                  {shareByTrip[t.id] > 0 && <Muted>Diesel share {fmt(shareByTrip[t.id])} (indent #{(fillOfTrip[t.id] || []).join(", #")}) · display only</Muted>}
                  {pinned[t.id] > 0 && <Muted>Paid against this trip: {fmt(pinned[t.id])}</Muted>}
                  {t.invoiceId && <Muted>On invoice {nm(D.invoices.map(i => ({ id: i.id, name: i.invoiceNo })), t.invoiceId)}</Muted>}
                  {t.note && <Muted>{t.note}</Muted>}
                </div>
                {P.admin && <div style={{ display: "flex", flexDirection: "column", gap: 4 }}><Btn sm outline onClick={() => setForm({ kind: "edit", t })}>Correct</Btn><Btn sm outline onClick={() => remove(t)}>Delete</Btn></div>}
              </div>
            </Card>
          ))}
        </div>
      ))}
      {/* called as functions (not <Components/>) so an open form keeps what was typed when the 45-second refresh re-renders this screen */}
      {form && form.kind === "add" && AddForm()}
      {form && form.kind === "edit" && EditForm({ t: form.t })}
      {form && form.kind === "reprice" && RepriceForm()}
      {form && form.kind === "attach" && AttachForm({ fill: form.fill })}
    </div>
  );
}

// ═══════════════════════════════ PAYMENTS ═══════════════════════════════════
const MODES = ["Cash", "UPI", "Bank transfer", "Cheque"].map(m => ({ v: m, l: m }));
const KIND_LABEL = { owner_paid: "Paid to owner", owner_returned: "Returned by owner", payee_paid: "Paid to payee", company_received: "Received from company" };

function PaymentsTab({ h }) {
  const { C, Btn, PillBar, fmt } = ui();
  const { data: D, P } = h;
  const [sec, setSec] = useState("payments");
  const [kind, setKind] = useState("");
  const [fromD, setFromD] = useState(""); const [toD, setToD] = useState("");
  const [form, setForm] = useState(null);       // {edit?} for a payment, {inv?} for an invoice
  const [shown, setShown] = useState(40);
  const close = () => setForm(null);

  const who = p => p.kind === "payee_paid" ? `${nm(D.payees, p.payeeId)} · ${p.head}` : p.kind === "company_received" ? nm(D.companies, p.companyId)
    : `${nm(D.owners, p.ownerId)}${p.vehicleId ? " · " + nm(D.vehicles.map(v => ({ id: v.id, name: v.truckNo })), p.vehicleId) : ""}`;
  const list = D.payments.filter(p => (!kind || p.kind === kind) && (!fromD || p.date >= fromD) && (!toD || p.date <= toD))
    .sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.ts - a.ts);

  const delPayment = async p => {
    if (!window.confirm(`Delete this ${fmt(p.amount)} payment (${who(p)})? The change log keeps a copy.`)) return;
    try {
      await MurumDB.save("changelog", h.change("mye_murum_payments", p.id, "delete", p, null));
      for (const a of D.paymentAllocs.filter(x => x.paymentId === p.id)) await MurumDB.remove("paymentAllocs", a.id);
      await MurumDB.remove("payments", p.id);
      await h.load();
    } catch (e) { alert("Could not delete: " + (e.message || e)); }
  };
  const delInvoice = async inv => {
    if (!window.confirm(`Delete invoice ${inv.invoiceNo}? Its trips become un-invoiced again. The change log keeps a copy.`)) return;
    try {
      const plan = PM.invoiceLinkPlan(inv.id, [], D.trips);
      if (plan.unlink.length) await MurumDB.saveMany("trips", plan.unlink);
      await MurumDB.save("changelog", h.change("mye_murum_invoices", inv.id, "delete", inv, null));
      await MurumDB.remove("invoices", inv.id);
      await h.load();
    } catch (e) { alert("Could not delete: " + (e.message || e)); }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <PillBar items={[{ id: "payments", label: "Payments", color: C.purple }, { id: "invoices", label: "Company invoices", color: C.orange }]} active={sec} onSelect={setSec} />
      {sec === "payments" && (<>
        <Btn full onClick={() => setForm({ kind: "payment" })}>＋ Record payment</Btn>
        <PillBar items={[{ id: "", label: "All", color: C.muted }, ...Object.entries(KIND_LABEL).map(([id, label]) => ({ id, label, color: C.purple }))]} active={kind} onSelect={setKind} />
        <div style={{ display: "flex", gap: 8 }}><DateInput label="From" value={fromD} onChange={setFromD} half /><DateInput label="To" value={toD} onChange={setToD} half /></div>
        {!list.length && <Empty>No payments recorded.</Empty>}
        {list.slice(0, shown).map(p => {
          const pins = D.paymentAllocs.filter(a => a.paymentId === p.id);
          return (
            <Card key={p.id}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 800, color: C.text }}>{KIND_LABEL[p.kind]} · {fmt(p.amount)}</div>
                  <Muted>{who(p)} · {fmtDay(p.date)}</Muted>
                  <Muted>{[p.mode, p.reference ? "Ref " + p.reference : "", p.note].filter(Boolean).join(" · ")}</Muted>
                  {p.deduction > 0 && <Muted>Deduction {fmt(p.deduction)}: {p.deductionReason}</Muted>}
                  {pins.length > 0 && <Muted>Pinned to {pins.length} trip(s): {fmt(pins.reduce((s, a) => s + a.amount, 0))}</Muted>}
                </div>
                {P.admin && <div style={{ display: "flex", flexDirection: "column", gap: 4 }}><Btn sm outline onClick={() => setForm({ kind: "payment", edit: p })}>Edit</Btn><Btn sm outline onClick={() => delPayment(p)}>Delete</Btn></div>}
              </div>
            </Card>
          );
        })}
        {list.length > shown && <Btn outline onClick={() => setShown(n => n + 40)}>Show more</Btn>}
      </>)}
      {sec === "invoices" && (<>
        <Btn full onClick={() => setForm({ kind: "invoice" })} disabled={!D.companies.length}>＋ Add company invoice</Btn>
        {!D.invoices.length && <Empty>No invoices recorded.</Empty>}
        {[...D.invoices].sort((a, b) => (b.invoiceDate || "").localeCompare(a.invoiceDate || "") || b.ts - a.ts).map(inv => {
          const ts = D.trips.filter(t => t.invoiceId === inv.id); const sm = PM.invoiceSummary(inv, ts);
          return (
            <Card key={inv.id}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 800, color: C.text }}>{inv.invoiceNo} · {fmt(inv.amount)}</div>
                  <Muted>{nm(D.companies, inv.companyId)} · {fmtDay(inv.invoiceDate)} · {ts.length} trip(s) · {fmtTons(sm.tons)}</Muted>
                  <Muted>Trips total {fmt(sm.tripsAmount)}{sm.difference !== 0 ? ` · difference ${money(sm.difference)}` : " · matches"}</Muted>
                </div>
                {P.admin && <div style={{ display: "flex", flexDirection: "column", gap: 4 }}><Btn sm outline onClick={() => setForm({ kind: "invoice", edit: inv })}>Edit</Btn><Btn sm outline onClick={() => delInvoice(inv)}>Delete</Btn></div>}
              </div>
            </Card>
          );
        })}
      </>)}
      {/* called as functions so an open form keeps what was typed across the 45-second refresh */}
      {form && form.kind === "payment" && PaymentForm({ h, edit: form.edit, onClose: close })}
      {form && form.kind === "invoice" && InvoiceForm({ h, edit: form.edit, onClose: close })}
    </div>
  );
}

function PaymentForm({ h, edit, onClose }) {
  const { fmt, today, uid, nowTs, Scan, C } = ui();
  const { data: D, user } = h;
  const act = l => l.filter(x => x.active !== false);
  const init = edit ? {
    kind: edit.kind, date: edit.date, ownerId: edit.ownerId, vehicleId: edit.vehicleId, payeeId: edit.payeeId, head: edit.head, companyId: edit.companyId,
    amount: String(edit.amount), deduction: edit.deduction ? String(edit.deduction) : "", deductionReason: edit.deductionReason, mode: edit.mode || "Cash", reference: edit.reference, note: edit.note,
    pins: Object.fromEntries(D.paymentAllocs.filter(a => a.paymentId === edit.id).map(a => [a.tripId, String(a.amount)])),
  } : { kind: "owner_paid", date: today(), ownerId: "", vehicleId: "", payeeId: "", head: "material", companyId: "", amount: "", deduction: "", deductionReason: "", mode: "UPI", reference: "", note: "", pins: {} };
  const payId = edit ? edit.id : null;       // for a new payment the id is made at save time
  const ctxFor = (extra = {}) => ({ owners: D.owners, vehicles: D.vehicles, vehicleOwners: D.vehicleOwners, payees: D.payees, companies: D.companies, payments: D.payments, today: today(), id: payId || "new",
    user: edit ? edit.createdBy : user.name, at: edit ? edit.createdAt : nowTs(), ts: edit ? edit.ts : Date.now(), ...extra });
  const pinList = v => Object.entries(v.pins || {}).map(([tripId, amount]) => ({ tripId, amount }));
  const canPin = v => v.kind === "owner_paid" && !!v.vehicleId;

  const fields = v => {
    const f = [{ k: "kind", label: "What happened", opts: Object.entries(KIND_LABEL).map(([k, l]) => ({ v: k, l })) }, { k: "date", label: "Date", type: "date" }];
    if (v.kind === "owner_paid" || v.kind === "owner_returned") f.push(
      { k: "ownerId", label: "Vehicle owner", opts: opt(act(D.owners), "Select owner") },
      { k: "vehicleId", label: "Vehicle (optional)", opts: opt(PM.vehiclesOfOwner(v.ownerId, D.vehicles, D.vehicleOwners), "Whole owner (not one vehicle)"), note: "Pick a vehicle to tie the payment to it and to pin it to trips." });
    if (v.kind === "payee_paid") f.push({ k: "payeeId", label: "Payee", opts: opt(act(D.payees), "Select payee"), half: true }, { k: "head", label: "For", opts: [{ v: "material", l: "Material" }, { v: "loading", l: "Loading" }, { v: "royalty", l: "Royalty" }], half: true });
    if (v.kind === "company_received") f.push({ k: "companyId", label: "Company", opts: opt(act(D.companies), "Select company") });
    f.push({ k: "amount", label: v.kind === "company_received" ? "Amount received (₹)" : "Amount (₹)", type: "number" });
    if (v.kind === "company_received") f.push({ k: "deduction", label: "Company deduction (₹, if any)", type: "number", half: true, note: "Moisture, shortage, TDS…" }, { k: "deductionReason", label: "Deduction reason", half: true });
    f.push({ k: "mode", label: "Mode", opts: MODES }, { k: "reference", label: "Reference / UTR no.", placeholder: "Bank / UPI reference (blank for cash)", note: "Each reference can be recorded only once." }, { k: "note", label: "Note (optional)" });
    return f;
  };

  // Scan a payment screenshot: fills amount, date, reference and, when the name matches, the person paid.
  const applyScan = (r, v, setV) => {
    const patch = { mode: "Bank transfer" };
    if (r.amount) patch.amount = String(r.amount);
    if (r.paymentDate) patch.date = r.paymentDate;
    const ref = r.referenceNo || r.transactionId; if (ref) patch.reference = String(ref);
    if (r.paidTo) {
      patch.note = [v.note, "To: " + r.paidTo].filter(Boolean).join(" · ");
      const hay = String(r.paidTo).toLowerCase();
      const hit = l => act(l).find(x => x.name.toLowerCase().split(/\s+/).some(p => p.length >= 3 && hay.includes(p)));
      if (v.kind === "owner_paid" || v.kind === "owner_returned") { const o = hit(D.owners); if (o && !v.ownerId) patch.ownerId = o.id; }
      if (v.kind === "payee_paid") { const o = hit(D.payees); if (o && !v.payeeId) patch.payeeId = o.id; }
      if (v.kind === "company_received") { const o = hit(D.companies); if (o && !v.companyId) patch.companyId = o.id; }
    }
    setV(p => ({ ...p, ...patch }));
  };
  const header = !edit && Scan ? (v, setV) => (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      <Scan onResult={r => applyScan(r, v, setV)} />
      <span style={{ fontSize: 11, color: C.muted }}>Scan a payment screenshot, or fill the form by hand. Check what was read before saving.</span>
    </div>
  ) : null;

  // Pin the payment to trips of the chosen vehicle (display only: the vehicle balance does not change).
  const extra = (v, setV) => {
    if (!canPin(v)) return null;
    const mine = D.trips.filter(t => t.vehicleId === v.vehicleId).sort((a, b) => (b.entryDate || "").localeCompare(a.entryDate || ""));
    if (!mine.length) return <Muted>This vehicle has no trips yet.</Muted>;
    const others = D.paymentAllocs;
    const toggle = t => setV(p => {
      const pins = { ...p.pins };
      if (pins[t.id] !== undefined) delete pins[t.id]; else pins[t.id] = "";
      const sug = PM.suggestAllocs(Object.keys(pins), PM_num(p.amount), D.trips, others, payId);
      return { ...p, pins: Object.fromEntries(Object.keys(pins).map(k => [k, String((sug.find(x => x.tripId === k) || {}).amount ?? 0)])) };
    });
    const sum = pinList(v).reduce((s, a) => s + PM_num(a.amount), 0);
    return (
      <div style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: 10, display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ fontWeight: 800, fontSize: 12, color: C.text }}>Pin to trips (optional)</div>
        <Muted>Tick the trips this payment was for. It is split oldest first; you can change each amount. Anything not pinned stays on account. The vehicle balance does not change.</Muted>
        {mine.map(t => {
          const room = PM_num(t.ownerAmount) - others.filter(a => a.tripId === t.id && a.paymentId !== payId).reduce((s, a) => s + a.amount, 0);
          const on = v.pins[t.id] !== undefined;
          return (
            <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 8, opacity: room <= 0 && !on ? 0.5 : 1 }}>
              <input type="checkbox" aria-label={`Pin ${t.entryDate} ${t.tons} t`} checked={on} onChange={() => toggle(t)} disabled={room <= 0 && !on} />
              <div style={{ flex: 1, fontSize: 12, color: C.text }}>{fmtDay(t.entryDate)} · {fmtTons(t.tons)} · earned {fmt(t.ownerAmount)}{room < t.ownerAmount ? ` · unpaid ${fmt(Math.max(0, room))}` : ""}</div>
              {on && <input aria-label={`Amount on ${t.entryDate}`} value={v.pins[t.id]} onChange={e => setV(p => ({ ...p, pins: { ...p.pins, [t.id]: e.target.value } }))} style={{ width: 90, padding: 6, borderRadius: 8, border: `1px solid ${C.border}`, textAlign: "right" }} />}
            </div>
          );
        })}
        <Muted>Pinned {fmt(sum)} of {fmt(PM_num(v.amount))}</Muted>
      </div>
    );
  };

  const validate = v => PM.paymentProblem(v, ctxFor()) || (canPin(v) ? PM.allocProblem(pinList(v), PM_num(v.amount), v.vehicleId, D.trips, D.paymentAllocs, payId) : "");
  const onSave = async v => {
    const pid = payId || uid();
    const rec = PM.buildPayment(v, ctxFor({ id: pid }));
    if (edit) rec.imagePath = edit.imagePath;
    await MurumDB.save("payments", rec);
    // The pins are replaced as a set: old ones removed, the new ones saved.
    const old = D.paymentAllocs.filter(a => a.paymentId === pid);
    for (const a of old) await MurumDB.remove("paymentAllocs", a.id);
    const pins = canPin(v) ? pinList(v).filter(a => PM_num(a.amount) > 0) : [];
    if (pins.length) await MurumDB.saveMany("paymentAllocs", pins.map(a => ({ id: uid(), paymentId: pid, tripId: a.tripId, amount: PM_num(a.amount), ts: Date.now(), createdBy: user.name })));
    if (edit) await MurumDB.save("changelog", h.change("mye_murum_payments", pid, "edit", edit, rec));
    h.log && h.log("MURUM_PAYMENT", `${v.kind} ${v.amount}`);
    await h.load();
  };
  return <FormSheet key={"pay" + (edit ? edit.id : "new")} title={edit ? "Edit payment" : "Record payment"} init={init} fields={fields} validate={validate} onSave={onSave} onClose={onClose} header={header} extra={extra} />;
}
const PM_num = x => num(x);

function InvoiceForm({ h, edit, onClose }) {
  const { fmt, today, uid, nowTs } = ui();
  const { data: D, user } = h;
  const invId = edit ? edit.id : null;
  const init = { companyId: edit ? edit.companyId : (D.companies.filter(c => c.active)[0] || {}).id || "", invoiceNo: edit ? edit.invoiceNo : "", invoiceDate: edit ? edit.invoiceDate : today(),
    amount: edit ? String(edit.amount) : "", note: edit ? edit.note : "", tripIds: edit ? D.trips.filter(t => t.invoiceId === edit.id).map(t => t.id) : [] };
  const ctxFor = (extra = {}) => ({ trips: D.trips, invoices: D.invoices, id: invId || "new", user: user.name, at: nowTs(), ts: edit ? edit.ts : Date.now(), ...extra });
  const avail = v => D.trips.filter(t => t.companyId === v.companyId && (!t.invoiceId || t.invoiceId === invId)).sort((a, b) => (a.entryDate || "").localeCompare(b.entryDate || ""));
  const extra = (v, setV) => {
    const { C } = ui();
    const ts = avail(v);
    const chosen = D.trips.filter(t => v.tripIds.includes(t.id));
    const sm = PM.invoiceSummary({ amount: PM_num(v.amount) }, chosen);
    return (
      <div style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: 10, display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ fontWeight: 800, fontSize: 12, color: C.text }}>Trips on this invoice</div>
        {!ts.length && <Muted>No un-invoiced trips for this company.</Muted>}
        {ts.map(t => (
          <label key={t.id} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12, color: C.text }}>
            <input type="checkbox" aria-label={`Trip ${t.entryDate} ${t.truckNo}`} checked={v.tripIds.includes(t.id)} onChange={() => setV(p => ({ ...p, tripIds: p.tripIds.includes(t.id) ? p.tripIds.filter(x => x !== t.id) : [...p.tripIds, t.id] }))} />
            {fmtDay(t.entryDate)} · {t.truckNo} · {fmtTons(t.tons)} · {fmt(t.companyAmount)}
          </label>
        ))}
        <Muted>{chosen.length} trip(s) · {fmtTons(sm.tons)} · trips total {fmt(sm.tripsAmount)}{PM_num(v.amount) > 0 ? ` · invoice ${fmt(PM_num(v.amount))} · difference ${money(sm.difference)}` : ""}</Muted>
      </div>
    );
  };
  return <FormSheet key={"inv" + (edit ? edit.id : "new")} title={edit ? "Edit invoice" : "Add company invoice"} init={init} onClose={onClose} extra={extra}
    fields={[{ k: "companyId", label: "Company", opts: opt(D.companies.filter(c => c.active || (edit && c.id === edit.companyId)), "Select") }, { k: "invoiceNo", label: "Invoice number", half: true }, { k: "invoiceDate", label: "Invoice date", type: "date", half: true },
      { k: "amount", label: "Invoice amount (₹)", type: "number" }, { k: "note", label: "Note (optional)" }]}
    validate={v => PM.invoiceProblem(v, ctxFor())}
    onSave={async v => {
      const iid = invId || uid();
      const rec = PM.buildInvoice(v, ctxFor({ id: iid }));
      if (edit) rec.imagePath = edit.imagePath;
      await MurumDB.save("invoices", rec);
      const plan = PM.invoiceLinkPlan(iid, v.tripIds, D.trips);
      const changed = [...plan.link, ...plan.unlink];
      if (changed.length) await MurumDB.saveMany("trips", changed);
      if (edit) await MurumDB.save("changelog", h.change("mye_murum_invoices", iid, "edit", edit, rec));
      await h.load();
    }} />;
}

// ═══════════════════════════════ LEDGERS ════════════════════════════════════
const detailOf = (r, fmt) => {
  if (r.kind === "Trip") return `${fmtTons(r.tons)} × ${fmt(r.rate)}${r.truckNo ? " · " + r.truckNo : ""}`;
  if (r.kind === "Diesel") return `${r.detail}${r.cash ? ` (diesel ${fmt(r.diesel)} + cash ${fmt(r.cash)})` : ""}`;
  return r.detail || "";
};
function LedgerTable({ rows }) {
  const { fmt } = ui();
  return <BTable columns={[{ key: "date", label: "Date", nowrap: true }, { key: "kind", label: "Entry" }, { key: "detail", label: "Detail", w: 150 }, { key: "amount", label: "Amount", right: true }, { key: "balance", label: "Balance", right: true }]}
    rows={rows.map(r => ({ date: fmtDay(r.date), kind: r.kind, detail: detailOf(r, fmt), amount: money(r.amount), balance: money(r.balance), _neg: r.amount < 0 }))} empty="No entries in this period." />;
}

function LedgersTab({ h }) {
  const { C, Btn, PillBar, Field } = ui();
  const { data: D } = h;
  const [sec, setSec] = useState("vehicles");
  const [fromD, setFromD] = useState(""); const [toD, setToD] = useState("");
  const [pick, setPick] = useState("");
  const [head, setHead] = useState("material");
  const f = { from: fromD || undefined, to: toD || undefined };
  const data = { trips: D.trips, dieselRequests: D.dieselRequests, payments: D.payments, openings: D.openings, vehicleOwners: D.vehicleOwners };
  const Row = ({ title, sub, amount, onClick }) => (
    <Card><div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, cursor: "pointer" }} onClick={onClick}>
      <div><div style={{ fontWeight: 800, color: C.text }}>{title}</div><Muted>{sub}</Muted></div>
      <div style={{ fontWeight: 800, color: amount < 0 ? C.red : C.text }}>{money(amount)}</div>
    </div></Card>
  );
  const back = () => setPick("");
  const Back = () => <Btn sm outline onClick={back}>← All</Btn>;

  const VehicleView = () => {
    if (!pick) return D.vehicles.length ? D.vehicles.map(v => { const l = vehicleLedger(data, v, f); return <Row key={v.id} title={v.truckNo} sub={`${nm(D.owners, v.ownerId)} · ${l.trips} trip(s) · ${fmtTons(l.tons)}`} amount={l.balance} onClick={() => setPick(v.id)} />; }) : <Empty>No vehicles yet.</Empty>;
    const v = D.vehicles.find(x => x.id === pick); if (!v) return null;
    const l = vehicleLedger(data, v, f);
    return (<>
      <Back />
      <div style={{ fontWeight: 900, color: C.text }}>{v.truckNo} · {nm(D.owners, v.ownerId)}</div>
      <SummaryBoxes items={[{ label: "Tons supplied", value: fmtTons(l.tons), sub: `${l.trips} trip(s)` }, { label: "Transport earned", value: money(l.earned) },
        { label: "Diesel deducted", value: money(l.diesel) }, { label: "Paid / returned", value: `${money(l.paid)} / ${money(l.returned)}` },
        { label: l.balance >= 0 ? "M Yantra owes owner" : "Vehicle owes M Yantra", value: money(Math.abs(l.balance)), color: l.balance < 0 ? C.red : C.green }]} />
      {l.pendingFullTank > 0 && <Warn>{l.pendingFullTank} full-tank diesel request(s) are waiting for their amount and are not deducted yet.</Warn>}
      <LedgerTable rows={l.rows} />
      <Muted>+ means M Yantra owes the owner; − means the vehicle owes M Yantra. Diesel is deducted on the day it was confirmed.</Muted>
    </>);
  };
  const OwnerView = () => {
    if (!pick) return D.owners.length ? D.owners.map(o => { const s = ownerSummary(data, o, D.vehicles, f); return <Row key={o.id} title={o.name} sub={`${s.vehicles.length} vehicle(s) · ${fmtTons(s.tons)}`} amount={s.balance} onClick={() => setPick(o.id)} />; }) : <Empty>No owners yet.</Empty>;
    const o = D.owners.find(x => x.id === pick); if (!o) return null;
    const s = ownerSummary(data, o, D.vehicles, f);
    return (<>
      <Back />
      <div style={{ fontWeight: 900, color: C.text }}>{o.name}</div>
      <SummaryBoxes items={[{ label: "Tons supplied", value: fmtTons(s.tons) }, { label: s.balance >= 0 ? "M Yantra owes owner" : "Owner owes M Yantra", value: money(Math.abs(s.balance)), color: s.balance < 0 ? C.red : C.green }]} />
      <BTable columns={[{ key: "truck", label: "Vehicle" }, { key: "trips", label: "Trips", right: true }, { key: "tons", label: "Tons", right: true }, { key: "earned", label: "Earned", right: true }, { key: "diesel", label: "Diesel", right: true }, { key: "paid", label: "Paid", right: true }, { key: "bal", label: "Balance", right: true }]}
        rows={s.vehicles.map(x => ({ truck: x.vehicle.truckNo, trips: x.trips, tons: fmtTons(x.tons), earned: money(x.earned), diesel: money(-x.diesel), paid: money(-x.paid + x.returned), bal: money(x.balance), _neg: x.balance < 0 }))}
        totals={{ truck: "Vehicles total", bal: money(s.vehiclesBalance) }} />
      {(s.ownerPaid > 0 || s.ownerReturned > 0) && <Muted>Paid to the owner directly (not tied to a vehicle): {money(s.ownerPaid)}{s.ownerReturned ? ` · returned ${money(s.ownerReturned)}` : ""}. A shortfall on one vehicle is set off against another vehicle's credit when the owner is paid.</Muted>}
    </>);
  };
  const PayeeView = () => {
    const list = D.payees.filter(p => D.trips.some(t => t[head + "PayeeId"] === p.id) || D.payments.some(x => x.kind === "payee_paid" && x.head === head && x.payeeId === p.id) || D.openings.some(o => o.partyType === head && o.partyId === p.id));
    const heads = ["material", "loading", "royalty"];
    return (<>
      <PillBar items={heads.map(k => ({ id: k, label: k[0].toUpperCase() + k.slice(1), color: C.purple }))} active={head} onSelect={k => { setHead(k); setPick(""); }} />
      {!pick ? (list.length ? list.map(p => { const l = payeeLedger(data, head, p.id, f); return <Row key={p.id} title={p.name} sub={`${fmtTons(l.tons)}`} amount={l.balance} onClick={() => setPick(p.id)} />; }) : <Empty>No {head} entries yet.</Empty>) : (() => {
        const p = D.payees.find(x => x.id === pick); if (!p) return null;
        const l = payeeLedger(data, head, p.id, f);
        return (<><Back /><div style={{ fontWeight: 900, color: C.text }}>{p.name} · {head}</div>
          <SummaryBoxes items={[{ label: "Tons", value: fmtTons(l.tons) }, { label: l.balance >= 0 ? "M Yantra owes" : "Paid in advance", value: money(Math.abs(l.balance)), color: l.balance < 0 ? C.red : C.green }]} />
          <LedgerTable rows={l.rows} /></>);
      })()}
    </>);
  };
  const CompanyView = () => D.companies.length ? D.companies.map(c => {
    const l = companyLedger(data, c.id, f);
    if (pick !== c.id) return <Row key={c.id} title={c.name} sub={`${fmtTons(l.tons)} delivered · billed ${money(l.billed)}`} amount={l.balance} onClick={() => setPick(c.id)} />;
    return (<div key={c.id} style={{ display: "flex", flexDirection: "column", gap: 10 }}><Back /><div style={{ fontWeight: 900, color: C.text }}>{c.name}</div>
      <SummaryBoxes items={[{ label: "Billed (tons × company rate)", value: money(l.billed), sub: fmtTons(l.tons) }, { label: "Received", value: money(l.received) }, { label: "Deductions", value: money(l.deducted) }, { label: "Balance to receive", value: money(l.balance), color: l.balance > 0 ? C.green : C.text }]} />
      <LedgerTable rows={l.rows} /><Muted>+ means the company owes M Yantra.</Muted></div>);
  }) : <Empty>No company yet.</Empty>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <PillBar items={[{ id: "vehicles", label: "Vehicles", color: C.blue }, { id: "owners", label: "Owners", color: C.orange }, { id: "payees", label: "Payees", color: C.purple }, { id: "company", label: "Company", color: C.green }]} active={sec} onSelect={k => { setSec(k); setPick(""); }} />
      <div style={{ display: "flex", gap: 8 }}><DateInput label="From" value={fromD} onChange={setFromD} half /><DateInput label="To" value={toD} onChange={setToD} half /></div>
      {sec === "vehicles" && <VehicleView />}
      {sec === "owners" && <OwnerView />}
      {sec === "payees" && <PayeeView />}
      {sec === "company" && <CompanyView />}
    </div>
  );
}

// ═════════════════════════════════ SETUP ════════════════════════════════════
function SetupTab({ h }) {
  const { C, Btn, PillBar, fmt, today, uid } = ui();
  const { data: D, user } = h;
  const [sec, setSec] = useState("contract");
  const [form, setForm] = useState(null);
  const [rateKind, setRateKind] = useState("owner");
  const [scope, setScope] = useState({ contractId: "", sourceId: "" });
  const ACTIVE = { k: "active", label: "Status", opts: [{ v: "yes", l: "Active" }, { v: "no", l: "Inactive (hidden from pickers)" }] };
  const open = (kind, edit, extra) => setForm({ kind, edit, extra });
  const close = () => setForm(null);
  const e = form && form.edit;

  // Every save writes a change-log row for edits, then reloads so the screen shows what the database now holds.
  const saveMaster = async (key, table, edit, rec) => {
    await MurumDB.save(key, rec);
    if (edit) await MurumDB.save("changelog", h.change(table, rec.id, "edit", edit, rec));
    await h.load();
  };
  const newRec = () => ({ id: uid(), ...h.meta() });
  const activeOf = v => v.active === "yes";
  const initActive = r => (!r || r.active ? "yes" : "no");

  const activeContracts = D.contracts.filter(c => c.active);
  const contractLabel = c => `${c.name} · ${nm(D.companies, c.companyId)}`;
  const scopeContractId = scope.contractId || (activeContracts[0] || {}).id || "";
  const scopeSourceId = scope.sourceId || (D.sources.filter(s => s.active)[0] || {}).id || "";

  const renderForm = () => {
    if (!form) return null;
    const { kind } = form;
    if (kind === "company") {
      return <FormSheet key={"co" + (e ? e.id : "new")} title={e ? "Edit company" : "Add company"} onClose={close}
        init={{ name: e ? e.name : "", contact: e ? e.contact : "", active: initActive(e) }}
        fields={[{ k: "name", label: "Company name" }, { k: "contact", label: "Contact (optional)" }, ACTIVE]}
        validate={v => !v.name.trim() ? "Enter a name." : S.nameTaken(D.companies, v.name, e && e.id) ? "That name already exists." : ""}
        onSave={v => saveMaster("companies", "mye_murum_companies", e, { ...(e || newRec()), name: v.name.trim(), contact: v.contact, active: activeOf(v) })} />;
    }
    if (kind === "contract") {
      return <FormSheet key={"ct" + (e ? e.id : "new")} title={e ? "Edit contract" : "Add contract"} onClose={close}
        init={{ companyId: e ? e.companyId : (D.companies.filter(c => c.active)[0] || {}).id || "", name: e ? e.name : "", destination: e ? e.destination : "", totalTons: e ? String(e.totalTons) : "", active: initActive(e) }}
        fields={[
          { k: "companyId", label: "Company", opts: opt(D.companies.filter(c => c.active || (e && c.id === e.companyId)), "Select") },
          { k: "name", label: "Contract name", placeholder: "e.g. Murum supply 25,000 MT" },
          { k: "destination", label: "Destination (optional)" },
          { k: "totalTons", label: "Total quantity (MT)", type: "number" },
          ACTIVE]}
        validate={v => S.contractProblem(v) || (S.nameTaken(D.contracts.filter(c => c.companyId === v.companyId), v.name, e && e.id) ? "That contract name already exists for this company." : "")}
        onSave={v => saveMaster("contracts", "mye_murum_contracts", e, { ...(e || newRec()), companyId: v.companyId, name: v.name.trim(), destination: v.destination, totalTons: num(v.totalTons), active: activeOf(v) })} />;
    }
    if (kind === "payee" || kind === "owner") {
      const key = kind === "payee" ? "payees" : "owners";
      const table = kind === "payee" ? "mye_murum_payees" : "mye_murum_owners";
      const label = kind === "payee" ? "payee" : "vehicle owner";
      return <FormSheet key={kind + (e ? e.id : "new")} title={(e ? "Edit " : "Add ") + label} onClose={close}
        init={{ name: e ? e.name : "", phone: e ? e.phone : "", active: initActive(e) }}
        fields={[{ k: "name", label: "Name" }, { k: "phone", label: "Phone (optional)" }, ACTIVE]}
        validate={v => !v.name.trim() ? "Enter a name." : S.nameTaken(D[key], v.name, e && e.id) ? "That name already exists." : ""}
        onSave={v => saveMaster(key, table, e, { ...(e || newRec()), name: v.name.trim(), phone: v.phone, active: activeOf(v) })} />;
    }
    if (kind === "source") {
      const pay = D.payees.filter(p => p.active);
      return <FormSheet key={"so" + (e ? e.id : "new")} title={e ? "Edit source" : "Add source"} onClose={close}
        init={{ name: e ? e.name : "", materialPayeeId: e ? e.materialPayeeId : "", loadingPayeeId: e ? e.loadingPayeeId : "", royaltyPayeeId: e ? e.royaltyPayeeId : "", active: initActive(e) }}
        fields={[
          { k: "name", label: "Source (loading point)" },
          { k: "materialPayeeId", label: "Material is paid to", opts: opt(pay, "Not set yet") },
          { k: "loadingPayeeId", label: "Loading is paid to", opts: opt(pay, "Not set yet") },
          { k: "royaltyPayeeId", label: "Royalty is paid to", opts: opt(pay, "Not set yet") },
          ACTIVE]}
        hint={() => <Muted>A trip takes these payees from its source when it is entered. Changing them later does not change trips already saved.</Muted>}
        validate={v => S.sourceProblem(v, D.payees, D.sources, e && e.id)}
        onSave={v => saveMaster("sources", "mye_murum_sources", e, { ...(e || newRec()), name: v.name.trim(), materialPayeeId: v.materialPayeeId, loadingPayeeId: v.loadingPayeeId, royaltyPayeeId: v.royaltyPayeeId, active: activeOf(v) })} />;
    }
    if (kind === "vehicle") {
      return <FormSheet key={"ve" + (e ? e.id : "new")} title={e ? "Edit vehicle" : "Add vehicle"} onClose={close}
        init={{ truckNo: e ? e.truckNo : "", ownerId: e ? e.ownerId : "" }}
        fields={e ? [{ k: "truckNo", label: "Truck number" }] : [{ k: "truckNo", label: "Truck number" }, { k: "ownerId", label: "Owner", opts: opt(D.owners.filter(o => o.active), "Select") }]}
        validate={v => S.truckProblem(v.truckNo, D.vehicles, e && e.id) || (!e && !D.owners.some(o => o.id === v.ownerId) ? "Choose the owner." : "")}
        onSave={async v => {
          const truckNo = v.truckNo.trim().toUpperCase();
          if (e) return saveMaster("vehicles", "mye_murum_vehicles", e, { ...e, truckNo });
          const rec = { ...newRec(), truckNo, ownerId: v.ownerId };
          // The vehicle is saved first; if the history row then fails the vehicle still exists with its owner, and the error is shown.
          await MurumDB.save("vehicles", rec);
          await MurumDB.save("vehicleOwners", { id: uid(), vehicleId: rec.id, ownerId: v.ownerId, fromDate: "", toDate: "", ts: Date.now(), createdBy: user.name });
          await h.load();
        }} />;
    }
    if (kind === "owner_change") {
      const hist = D.vehicleOwners.filter(o => o.vehicleId === e.id);
      return <FormSheet key={"oc" + e.id} title={`Change owner of ${e.truckNo}`} onClose={close}
        init={{ ownerId: "", fromDate: today() }}
        fields={[{ k: "ownerId", label: "New owner", opts: opt(D.owners.filter(o => o.active && o.id !== e.ownerId), "Select") }, { k: "fromDate", label: "New owner applies from", type: "date" }]}
        hint={() => <Muted>Today's owner: {nm(D.owners, e.ownerId)}. Trips already saved keep the owner they were entered with.</Muted>}
        validate={v => S.ownerChangeProblem(e, hist, v.ownerId, v.fromDate)}
        saveLabel="Change owner"
        onSave={async v => {
          const plan = S.ownerChangePlan(e, hist, v.ownerId, v.fromDate, uid);
          await MurumDB.save("vehicles", plan.vehicle);
          await MurumDB.saveMany("vehicleOwners", [...plan.closed.map(r => ({ ...r, ts: r.ts || Date.now() })), { ...plan.added, ts: Date.now(), createdBy: user.name }]);
          await MurumDB.save("changelog", h.change("mye_murum_vehicles", e.id, "edit", { ownerId: e.ownerId }, { ownerId: v.ownerId }));
          await h.load();
        }} />;
    }
    if (kind === "rate") {
      const contractKind = rateKind === "company" || rateKind === "owner";
      return <FormSheet key={"ra" + (e ? e.id : "new") + rateKind} title={(e ? "Edit " : "Add ") + rateKind + " rate"} onClose={close}
        init={{ rate: e ? String(e.rate) : "", effectiveFrom: e ? e.effectiveFrom : today() }}
        fields={[{ k: "rate", label: "Rate per MT (₹)", type: "number", half: true }, { k: "effectiveFrom", label: "Applies from", type: "date", half: true }]}
        hint={() => <Muted>{contractKind ? nm(D.contracts, scopeContractId) : nm(D.sources, scopeSourceId)} · applies to trips dated on or after this day. Trips already saved keep the rate they were entered with.</Muted>}
        validate={v => S.rateProblem({ kind: rateKind, rate: v.rate, effectiveFrom: v.effectiveFrom, contractId: scopeContractId, sourceId: scopeSourceId }, D.rates, e && e.id)}
        onSave={v => saveMaster("rates", "mye_murum_rates", e, { ...(e || newRec()), kind: rateKind, contractId: contractKind ? scopeContractId : "", sourceId: contractKind ? "" : scopeSourceId, rate: num(v.rate), effectiveFrom: v.effectiveFrom })} />;
    }
    return null;
  };

  const list = (items, render) => items.length ? items.map(render) : <Empty>Nothing added yet.</Empty>;
  const row = (key, title, sub, onEdit, extra) => (
    <Card key={key}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
        <div><div style={{ fontWeight: 800, color: C.text }}>{title}</div>{sub && <Muted>{sub}</Muted>}</div>
        <div style={{ display: "flex", gap: 6 }}>{extra}{onEdit && <Btn sm outline onClick={onEdit}>Edit</Btn>}</div>
      </div>
    </Card>
  );
  const inactive = a => (a ? "" : " (inactive)");

  const SECS = [
    { id: "contract", label: "Company & contract", color: C.accent },
    { id: "sources", label: "Sources", color: C.teal },
    { id: "payees", label: "Payees", color: C.purple },
    { id: "owners", label: "Owners", color: C.orange },
    { id: "vehicles", label: "Vehicles", color: C.blue },
    { id: "rates", label: "Rates", color: C.green },
  ];

  const rateScopeUI = () => {
    const contractKind = rateKind === "company" || rateKind === "owner";
    const scopeId = contractKind ? scopeContractId : scopeSourceId;
    const { Field } = ui();
    const hist = scopeId ? S.rateHistory(D.rates, rateKind, scopeId, today()) : [];
    const stateText = { current: "In force now", upcoming: "Upcoming", past: "Earlier" };
    const hint = { company: "What the company pays M Yantra per MT", owner: "Transportation paid to the vehicle owner per MT", material: "Paid to the material payee of the source, per MT", loading: "Paid to the loading payee of the source, per MT", royalty: "Royalty per MT" }[rateKind];
    return (<>
      <PillBar items={RATE_KINDS.map(k => ({ id: k, label: k[0].toUpperCase() + k.slice(1), color: C.green }))} active={rateKind} onSelect={setRateKind} />
      <Muted>{hint}. Company and owner rates belong to a contract; material, loading and royalty belong to a source.</Muted>
      {contractKind
        ? <Field label="Contract" value={scopeContractId} onChange={v => setScope(s => ({ ...s, contractId: v }))} opts={activeContracts.map(c => ({ v: c.id, l: contractLabel(c) }))} />
        : <Field label="Source" value={scopeSourceId} onChange={v => setScope(s => ({ ...s, sourceId: v }))} opts={D.sources.filter(s => s.active).map(s => ({ v: s.id, l: s.name }))} />}
      {!scopeId && <Warn>{contractKind ? "Add a company and a contract first (Company & contract)." : "Add a source first (Sources)."}</Warn>}
      {scopeId && <Btn full onClick={() => open("rate")}>＋ Add {rateKind} rate</Btn>}
      {scopeId && list(hist, r => row(r.id, `${fmt(r.rate)} per MT`, `From ${fmtDay(r.effectiveFrom)} · ${stateText[r.state]}`, () => open("rate", r)))}
    </>);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <PillBar items={SECS} active={sec} onSelect={setSec} />
      {sec === "contract" && (<>
        <Btn full onClick={() => open("company")}>＋ Add company</Btn>
        {D.companies.map(c => row(c.id, c.name + inactive(c.active), c.contact, () => open("company", c)))}
        <Btn full outline onClick={() => open("contract")} disabled={!D.companies.length}>＋ Add contract</Btn>
        {!D.companies.length && <Muted>Add the company first, then its contract (for example 25,000 MT).</Muted>}
        {D.contracts.map(c => row(c.id, c.name + inactive(c.active), `${nm(D.companies, c.companyId)} · ${fmtTons(c.totalTons)}${c.destination ? " · to " + c.destination : ""}`, () => open("contract", c)))}
      </>)}
      {sec === "sources" && (<>
        <Btn full onClick={() => open("source")}>＋ Add source</Btn>
        <Muted>Payees can differ from source to source. Add the payees first (Payees).</Muted>
        {list(D.sources, s => row(s.id, s.name + inactive(s.active),
          `Material: ${s.materialPayeeId ? nm(D.payees, s.materialPayeeId) : "not set"} · Loading: ${s.loadingPayeeId ? nm(D.payees, s.loadingPayeeId) : "not set"} · Royalty: ${s.royaltyPayeeId ? nm(D.payees, s.royaltyPayeeId) : "not set"}`, () => open("source", s)))}
      </>)}
      {sec === "payees" && (<>
        <Btn full onClick={() => open("payee")}>＋ Add payee</Btn>
        <Muted>People or offices M Yantra pays for material, loading or royalty. Each gets their own ledger.</Muted>
        {list(D.payees, p => row(p.id, p.name + inactive(p.active), p.phone, () => open("payee", p)))}
      </>)}
      {sec === "owners" && (<>
        <Btn full onClick={() => open("owner")}>＋ Add vehicle owner</Btn>
        {list(D.owners, o => row(o.id, o.name + inactive(o.active), [o.phone, `${D.vehicles.filter(v => v.ownerId === o.id).length} vehicle(s)`].filter(Boolean).join(" · "), () => open("owner", o)))}
      </>)}
      {sec === "vehicles" && (<>
        <Btn full onClick={() => open("vehicle")} disabled={!D.owners.length}>＋ Add vehicle</Btn>
        {!D.owners.length && <Muted>Add the vehicle owner first (Owners).</Muted>}
        {list(D.vehicles, v => {
          const hist = D.vehicleOwners.filter(o => o.vehicleId === v.id).sort((a, b) => (b.fromDate || "").localeCompare(a.fromDate || ""));
          return (
            <Card key={v.id}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <div><div style={{ fontWeight: 800, color: C.text }}>{v.truckNo}</div><Muted>Owner: {nm(D.owners, v.ownerId)}</Muted></div>
                <div style={{ display: "flex", gap: 6 }}><Btn sm outline onClick={() => open("owner_change", v)}>Change owner</Btn><Btn sm outline onClick={() => open("vehicle", v)}>Edit</Btn></div>
              </div>
              {hist.length > 1 && <div style={{ marginTop: 6 }}>{hist.map(o => <Muted key={o.id}>{nm(D.owners, o.ownerId)}: {o.fromDate ? fmtDay(o.fromDate) : "start"} → {o.toDate ? fmtDay(o.toDate) : "now"}</Muted>)}</div>}
            </Card>
          );
        })}
      </>)}
      {sec === "rates" && rateScopeUI()}
      {renderForm()}
    </div>
  );
}

// ═══════════════════════════ CHANGE LOG ═════════════════════════════════════
function LogTab({ h }) {
  const { C, Btn } = ui();
  const { data: D } = h;
  const [shown, setShown] = useState(40);
  const rows = [...D.changelog].sort((a, b) => b.ts - a.ts);
  const brief = o => {
    if (!o) return "—";
    const bits = [];
    if (o.name) bits.push(o.name);
    if (o.truckNo) bits.push(o.truckNo);
    if (o.rate !== undefined) bits.push(`rate ₹${o.rate}`);
    if (o.totalTons !== undefined) bits.push(`${o.totalTons} t`);
    if (o.ownerId !== undefined) bits.push(`owner ${nm(D.owners, o.ownerId)}`);
    if (o.active !== undefined) bits.push(o.active ? "active" : "inactive");
    return bits.join(" · ") || "—";
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {rows.length === 0 && <Empty>No changes recorded yet.</Empty>}
      {rows.slice(0, shown).map(r => (
        <Card key={r.id}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <div style={{ fontWeight: 800, color: C.text, textTransform: "capitalize" }}>{r.action} · {r.tableName.replace("mye_murum_", "")}</div>
            <Muted>{r.at}</Muted>
          </div>
          <Muted>By {r.by}</Muted>
          {(r.before || r.after) && <Muted>{brief(r.before)} → {brief(r.after)}</Muted>}
        </Card>
      ))}
      {rows.length > shown && <Btn outline onClick={() => setShown(s => s + 40)}>Show more</Btn>}
    </div>
  );
}
