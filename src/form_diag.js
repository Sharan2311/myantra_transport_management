// Form diagnostics: for every important form, record how long it took and why it did not go through, together with the phone
// and network it ran on, in the activity log. Nothing here may ever break the form: every part is guarded.
export function deviceInfo(nav = (typeof navigator !== "undefined" ? navigator : undefined)) {
  try {
    if (!nav) return "device unknown";
    const ua = String(nav.userAgent || "");
    const parts = [];
    const a = ua.match(/Android\s([\d.]+)/), i = ua.match(/OS (\d+)[_\d]* like Mac OS X/);
    parts.push(a ? `Android ${a[1]}` : i ? `iOS ${i[1]}` : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "OS ?");
    const br = ua.match(/(?:Edg|SamsungBrowser|OPR|Firefox|CriOS)\/(\d+)/) || ua.match(/Chrome\/(\d+)/);
    if (br) parts.push(`${/Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Browser" : /OPR\//.test(ua) ? "Opera" : /Firefox/.test(ua) ? "Firefox" : "Chrome"} ${br[1]}`);
    else if (/Safari\//.test(ua)) parts.push("Safari");
    const c = nav.connection;
    if (c) { if (c.effectiveType) parts.push(c.effectiveType); if (c.rtt != null) parts.push(`rtt ${c.rtt}ms`); if (c.downlink != null) parts.push(`${c.downlink}Mbps`); if (c.saveData) parts.push("data-saver"); }
    if (nav.onLine === false) parts.push("OFFLINE");
    return parts.join(" · ");
  } catch (_) { return "device unknown"; }
}
export function diagLine({ form, outcome, ms, reason, device }) {
  return [form, outcome, `${Math.round(ms || 0)} ms`, reason ? String(reason).slice(0, 300) : "", device].filter((x) => x !== "" && x != null).join(" · ");
}
export function startDiag(form, logFn, nav, now = () => Date.now()) {
  const t0 = now();
  const emit = (outcome, reason) => {
    try {
      if (typeof logFn !== "function") return;
      const r = logFn("FORM DIAG", diagLine({ form, outcome, ms: now() - t0, reason, device: deviceInfo(nav) }));
      if (r && typeof r.catch === "function") r.catch(() => {});
    } catch (_) { /* diagnostics must never break the form */ }
  };
  return { done: (extra) => emit("OK", extra), blocked: (reason) => emit("BLOCKED", reason), failed: (reason) => emit("FAILED", reason) };
}
