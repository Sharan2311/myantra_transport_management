// Cement vs murum diesel. Old rows have no material and are cement. Murum fills are owed to the pump like any other,
// but they never attach to a cement trip, never go on a loan and never auto-attach: the Murum module charges the owner instead.
export const isMurumDiesel = r => !!r && String(r.material || "").trim().toLowerCase() === "murum";
export const cementOnly = list => (list || []).filter(r => !isMurumDiesel(r));
export const murumOnly = list => (list || []).filter(isMurumDiesel);
export const materialLabel = r => (isMurumDiesel(r) ? "Murum" : "Cement");
