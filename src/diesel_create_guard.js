// Rules for creating a NEW diesel request (the form on the Diesel Requests screen).
export const CONFIRMED_BLOCK_MSG = "Either delete existing confirmed diesel request or attach LR to it for creating new diesel request";

export const normTruck = (s) => String(s || "").replace(/\s+/g, "").toUpperCase();

// A confirmed request (pump has issued the diesel, no LR attached yet, not added to the loan) blocks a new one for the same vehicle.
export function confirmedBlock(requests, truckNo) {
  const t = normTruck(truckNo);
  if (!t) return null;
  const hit = (requests || []).find((r) => r && r.status === "confirmed" && !r.loanAdded && normTruck(r.truckNo) === t);
  return hit ? { message: CONFIRMED_BLOCK_MSG, indentNo: hit.indentNo } : null;
}

// The same form filled again: an open request for the same vehicle, pump and amounts on the same day.
// (A refresh clears the form, so this is what catches "I clicked, the page reloaded, I filled it again".)
export function sameFormAlready(requests, f) {
  const t = normTruck(f.truckNo);
  return (requests || []).find((r) => r && r.status === "open" && normTruck(r.truckNo) === t &&
    String(r.pumpId || "") === String(f.pumpId || "") && r.date === f.date &&
    Number(r.dieselAmount ?? r.amount) === Number(f.dieselAmount) && Number(r.cashAmount || 0) === Number(f.cashAmount || 0)) || null;
}

// A vehicle may have only ONE open request at a time. To make another: edit the existing one (by its number), or the
// owner deletes it first. -> { indentNo, message } | null
export function openBlock(requests, truckNo) {
  const t = normTruck(truckNo);
  if (!t) return null;
  const hit = (requests || []).find((r) => r && r.status === "open" && normTruck(r.truckNo) === t);
  return hit ? { indentNo: hit.indentNo, message: `This vehicle already has an open diesel request: Indent #${hit.indentNo}. Edit that request (Indent #${hit.indentNo}), or ask the owner to delete it, and then create a new one.` } : null;
}

// The reason a new request cannot be made for this vehicle, if any: a confirmed request first, then an open one.
// -> { kind: "confirmed" | "open", indentNo, message } | null
// material: "murum" or "" (cement). The two never block each other. A murum fill is never "waiting for an LR", so a
// confirmed murum fill blocks nothing; only an open murum request blocks another open one for the same vehicle.
export function createBlock(requests, truckNo, material = "") {
  const murum = String(material || "").trim().toLowerCase() === "murum";
  const same = (requests || []).filter((r) => !!r && (String(r.material || "").trim().toLowerCase() === "murum") === murum);
  if (!murum) {
    const c = confirmedBlock(same, truckNo);
    if (c) return { kind: "confirmed", ...c };
  }
  const o = openBlock(same, truckNo);
  return o ? { kind: "open", ...o } : null;
}
