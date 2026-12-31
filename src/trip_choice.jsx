import { isMurumDiesel } from "./diesel_material.js";
import React, { useState, useEffect } from "react";
import { DieselTripPicker } from "./DieselTripPicker.jsx";

// "Pick the trip" step for diesel confirmations (pump PIN, receipt upload, owner approve).
// resolveTripChoice asks only when the vehicle has two or more eligible trips; the answer is saved on the request
// (chosenTripId, or noAutoAttach for "None of these") and the owner's app does the attach — see diesel_autoattach.js.
let host = null;
export const __setTripChoiceHost = (fn) => { host = fn; };

export async function resolveTripChoice(req, getCandidates) {
  if (isMurumDiesel(req)) return {};   // a murum fill goes to the owner's murum trips, never to a cement trip
  let candidates;
  try { candidates = await getCandidates(req.truckNo); }
  catch (e) { console.warn("trip candidates unavailable — confirming without a trip choice:", e?.message || e); return {}; }
  if (!candidates || candidates.length < 2 || !host) return {};
  const pick = await new Promise(resolve => host({ req, candidates, resolve }));
  return pick === "none" ? { noAutoAttach: true, chosenTripId: "" } : { chosenTripId: pick };
}

// Mounted once at the app root. Shows the chooser over everything; it can only be closed by choosing.
export function TripChoiceHost({ C }) {
  const [job, setJob] = useState(null);
  useEffect(() => { host = (j) => setJob(j); return () => { host = null; }; }, []);
  if (!job) return null;
  const done = (v) => { const j = job; setJob(null); j.resolve(v); };
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: C.card, borderRadius: 14, padding: 16, width: "100%", maxWidth: 420, maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 2 }}>Indent #{job.req.indentNo} · {job.req.truckNo}</div>
        <div style={{ color: C.muted, fontSize: 11, marginBottom: 10 }}>Which trip is this diesel for?</div>
        <DieselTripPicker C={C} candidates={job.candidates} onPick={(id) => done(id)} onNone={() => done("none")} />
      </div>
    </div>
  );
}
