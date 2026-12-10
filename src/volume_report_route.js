// Public share link plumbing — pure functions, tested in scripts/volume_report_route.test.mjs
import { buildReport } from "./volume_report_logic.js";

// "/r/<token>" (optional trailing slash) -> token; anything else -> null (normal app).
export function shareRouteFor(pathname) {
  const m = /^\/r\/([A-Za-z0-9_-]{32,128})\/?$/.exec(String(pathname || ""));
  return m ? m[1] : null;
}

const n = x => (Number.isFinite(+x) ? +x : 0);
// Database rows (snake_case) -> the month rows buildReport() takes. The zero-row sentinel (month = null) is dropped.
export function rowsFromDb(data) {
  const list = Array.isArray(data) ? data : [];
  const months = list.filter(r => r && r.month).map(r => ({
    month: r.month,
    cementTrips: n(r.cement_trips), cementTons: n(r.cement_tons), cementTurnover: n(r.cement_turnover),
    kodlaTons: n(r.kodla_tons), gunturTons: n(r.guntur_tons),
    huskTrips: n(r.husk_trips), huskTons: n(r.husk_tons), huskTurnover: n(r.husk_turnover),
  }));
  const since = list.map(r => r && r.husk_since).filter(Boolean).sort()[0] || null;
  return { months, badDate: 0, huskSince: since };
}

// rpc(name, args) -> {data, error} (the supabase client's .rpc). Never throws: failures come back as {ok:false, error}
// so the page can always show them. kind "invalid" = unknown or turned-off link; "failed" = could not load.
export async function loadPublicReport({ token, fy, today, rpc }) {
  let res;
  try { res = await rpc("mye_volume_report", { p_token: token, p_fy: fy }); }
  catch (e) { return { ok: false, kind: "failed", error: `Could not load the report: ${e?.message || e}` }; }
  if (res?.error) return { ok: false, kind: "failed", error: `Could not load the report: ${res.error.message || res.error}` };
  if (!Array.isArray(res?.data) || res.data.length === 0)
    return { ok: false, kind: "invalid", error: "This link is not valid or has been turned off. Please ask the sender for a new link." };
  return { ok: true, report: buildReport(rowsFromDb(res.data), { fy, today }) };
}
