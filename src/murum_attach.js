// Attaching a murum diesel fill to several trips of the same vehicle. DISPLAY ONLY: the whole fill is already deducted on the
// vehicle ledger on its confirmation date, so attaching never changes a balance. The split by tons lives in murum_logic.js.
import { attachProblem, dieselAttachments } from "./murum_logic.js";
const norm = s => String(s || "").replace(/\s+/g, "").toUpperCase();

// One row per confirmed murum fill: {request, cap, attachedTons, rows:[{tripId,tons,amount}], unattached, candidates:[trips still free to attach]}
export function fillRows(requests, trips, links = []) {
  const atts = dieselAttachments(requests, trips, links);
  const byReq = new Map((requests || []).map(r => [r.id, r]));
  return atts.map(a => {
    const request = byReq.get(a.requestId);
    const done = new Set(links.filter(l => l.requestId === a.requestId).map(l => l.tripId));
    const candidates = (trips || []).filter(t => norm(t.truckNo) === norm(request.truckNo) && !done.has(t.id));
    return { ...a, request, candidates };
  });
}

// meta = {by, ts, newId}. Returns {error, links}. The fill is the cap: shares are computed from the links, never typed.
export function buildLinks(request, tripIds, trips, existing, meta) {
  if (!tripIds || !tripIds.length) return { error: "Choose at least one trip.", links: [] };
  const byId = new Map((trips || []).map(t => [t.id, t]));
  const seen = new Set((existing || []).filter(l => l.requestId === request.id).map(l => l.tripId));
  const links = [];
  for (const id of tripIds) {
    const trip = byId.get(id);
    if (!trip) return { error: "A chosen trip was not found (it may have been deleted). Reload and try again.", links: [] };
    const why = attachProblem(request, trip, { truckNo: trip.truckNo }, [...existing || [], ...links.map(l => ({ requestId: l.requestId, tripId: l.tripId }))]);
    if (why) return { error: why, links: [] };
    seen.add(id);
    links.push({ id: meta.newId(), requestId: request.id, tripId: id, ts: meta.ts, createdBy: meta.by });
  }
  return { error: "", links };
}

// Link rows to remove: {requestId} = every trip of that fill, {requestId, tripId} = one.
export const unlinkRows = (links, { requestId, tripId }) => (links || []).filter(l => l.requestId === requestId && (!tripId || l.tripId === tripId));
