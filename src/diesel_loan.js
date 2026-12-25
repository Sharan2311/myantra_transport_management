import { isMurumDiesel } from "./diesel_material.js";
// Owner action: add a confirmed (not attached) diesel request to the vehicle's loan and keep the request on record.
export const LOAN_NOTE = "Extra diesel filled but not loaded and hence added this amount in loan for vehicle";

export const loanTxnId = (reqId) => `LOAN-DSLREQ-${reqId}`;

export function canAddToLoan(req) {
  if (!req) return "No request";
  if (isMurumDiesel(req)) return "A murum fill is charged to the vehicle owner in the Murum module, never to a loan";
  if (req.status !== "confirmed") return "Only a confirmed request can be added to the loan";
  if (req.lrNo || req.tripId) return "This request is already attached to an LR";
  if (req.loanAdded) return "Already added to the vehicle loan";
  return "";
}

export const loanNoteFor = (req, amount) =>
  `${LOAN_NOTE} ${String(req.truckNo || "").toUpperCase()} (₹${Number(amount).toLocaleString("en-IN")})`;

// Pure: returns the updated vehicle and request. The loan entry has a stable id, so applying twice never counts twice.
export function applyRequestToLoan(vehicle, req, { amount, by, at, date }) {
  const amt = Math.round(Number(amount) || 0);
  if (!vehicle) throw new Error("Vehicle not found");
  if (!(amt > 0)) throw new Error("Amount must be more than 0");
  const id = loanTxnId(req.id);
  const old = (vehicle.loanTxns || []).find((t) => t.id === id);
  // type "given": the loan screens show only "given" as a loan taken (any other type is shown as a Recovery), and the
  // loan screens show `ref` as the reason, so the extra-diesel message goes there.
  const why = `${LOAN_NOTE} ${String(req.truckNo || "").toUpperCase()} — Indent #${req.indentNo}`;
  // when it was added: kept from the first save (this entry is re-saved with the same id), so the time never moves
  const stampIt = old && old.addedAt ? { addedAt: old.addedAt, addedBy: old.addedBy } : { addedAt: new Date().toISOString(), addedBy: by };
  const txn = { ...stampIt, id, type: "given", date, amount: amt, lrNo: "", ref: why,
    note: `${why}. Added to loan by ${by}.` };
  const newVehicle = { ...vehicle,
    loan: (vehicle.loan || 0) + amt - (old ? old.amount || 0 : 0),
    loanTxns: [...(vehicle.loanTxns || []).filter((t) => t.id !== id), txn] };
  const note = loanNoteFor(req, amt);
  const remark = req.remark && !String(req.remark).includes(LOAN_NOTE) ? `${req.remark} | ${note}` : (req.remark && String(req.remark).includes(LOAN_NOTE) ? req.remark : note);
  const newReq = { ...req, loanAdded: true, loanAddedAmount: amt, loanAddedBy: by, loanAddedAt: at, remark };
  return { vehicle: newVehicle, request: newReq, txn };
}

// Owner action: close a confirmed, unattached request that has a remark (e.g. "Loaded in kori") with no trip and no loan.
// It stays "confirmed" with its full amount, so the pump balance still counts it. It reuses the loanAdded gate (which every
// attach list already honours) with a loan amount of 0, which is what marks it as "closed" and not "added to loan".
export const CLOSE_NOTE = "Closed by owner: no trip, no loan";

export const isClosedNoLoan = (req) => !!req && req.loanAdded === true && req.loanAddedAmount === 0;

export function canCloseNoLoan(req) {
  if (!req) return "No request";
  if (isMurumDiesel(req)) return "A murum fill is handled in the Murum module";
  if (req.status !== "confirmed") return "Only a confirmed request can be closed";
  if (req.lrNo || req.tripId) return "This request is already attached to an LR";
  if (isClosedNoLoan(req)) return "Already closed";
  if (req.loanAdded) return "Already added to the vehicle loan";
  if (!String(req.remark || "").trim()) return "Add a remark first (why it is not for a trip or a loan)";
  return "";
}

export function closeWithoutLoan(req, { by, at }) {
  const remark = String(req.remark || "").includes(CLOSE_NOTE) ? req.remark : `${req.remark} | ${CLOSE_NOTE}`;
  return { ...req, loanAdded: true, loanAddedAmount: 0, loanAddedBy: by, loanAddedAt: at, remark };
}

// Confirmed requests that never got an LR ("not attached"). recovered = the owner added it to the vehicle loan.
// Not recovered first, oldest first, so the ones that need action are at the top.
export function unattachedConfirmed(requests, nowMs = Date.now()) {
  const list = (requests || [])
    .filter((r) => r && r.status === "confirmed" && !r.lrNo && !r.tripId && !isMurumDiesel(r))
    .map((r) => {
      const t = Date.parse(`${r.date}T00:00:00+05:30`);
      const ageDays = Number.isFinite(t) ? Math.max(0, Math.floor((nowMs - t) / 86400000)) : null;
      return { req: r, recovered: r.loanAdded === true, closed: isClosedNoLoan(r), ageDays };
    });
  return list.sort((a, b) => (a.recovered - b.recovered) || ((b.ageDays ?? -1) - (a.ageDays ?? -1)));
}
