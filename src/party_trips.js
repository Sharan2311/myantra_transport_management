// Party Portal: which trips are listed. Every party trip is shown whatever its date or the user's role
// (there used to be a "party manager sees only trips older than 2 days" rule — removed on purpose).
// Only the financial-year range and the selected client narrow the list.
export function visiblePartyTrips(trips, { fyRange = null, selectedClient = "", defaultClient = "" } = {}) {
  return (trips || []).filter((t) => {
    if (t.orderType !== "party") return false;
    if (fyRange && (t.date < fyRange.start || t.date > fyRange.end)) return false;
    if (selectedClient && (t.client || defaultClient) !== selectedClient) return false;
    return true;
  });
}
