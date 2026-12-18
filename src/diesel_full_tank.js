// "Full tank" diesel requests: the amount is not known when the request is made (the pump fills the tank), so the request is saved
// with ₹0 diesel and fullTank = true. It can NOT be confirmed, attached to a trip or added to a loan until a real diesel amount
// (> 0) has been entered / read from the pump bill.

export const FULL_TANK_LABEL = "FULL TANK — amount pending";

// Still waiting for its real amount.
export const fullTankPending = (r) => !!r && !!r.fullTank && !(+r.confirmedAmount > 0);

// Create form. mode = "amount" | "full". Same messages as before for the amount mode.
export const validateCreate = ({ truck, mode, diesel, cash, pumpId }) => {
  if (String(truck || "").trim().length < 6) return "Enter complete truck number (min 6 characters)";
  if (mode === "full") { /* no diesel amount to enter */ }
  else if (!(+diesel > 0)) return "Diesel amount is required and must be greater than ₹0 — or choose Full tank";
  if (cash === "" || cash == null) return "Cash amount is required — enter 0 if no cash is being given";
  if (!pumpId) return "Select a Petrol Pump — it is mandatory for diesel requests";
  return "";
};

// Diesel part saved on the request: 0 for a full tank.
export const createDieselPart = (mode, diesel) => (mode === "full" ? 0 : +diesel || 0);

// A request that may be confirmed with this diesel amount? "" = yes, otherwise the message to show.
export const confirmError = (r, dieselAmount) => {
  if (r && r.fullTank && !(+dieselAmount > 0)) return `Indent #${r.indentNo} is a FULL TANK request — enter the actual diesel amount (from the pump bill) before confirming.`;
  return "";
};

// Used by trip attach / loan: an unconfirmed full tank has no real amount yet.
export const canUseAmount = (r) => !fullTankPending(r);
export const pendingAmountMessage = (r) => `Indent #${r.indentNo} is a FULL TANK request with no amount yet. Confirm it with the real diesel amount first.`;
