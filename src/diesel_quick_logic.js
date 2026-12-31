// The fast "Request diesel" page (/diesel). It does NOT load the app or any of its tables: only what one request needs.
// Pure rules live here so they can be tested; the page is DieselQuick.jsx.
import { normTruck } from "./diesel_create_guard.js";

// Roles that may create diesel requests = roles whose permissions include "diesel" in App.jsx (checked by scripts/diesel_quick.test.mjs).
export const DIESEL_REQUEST_ROLES = ["owner", "manager", "fleet_manager", "operator", "accounts"];
export const canRequestDiesel = (user) => !!user && String(user.role || "").split(",").map((r) => r.trim()).some((r) => DIESEL_REQUEST_ROLES.includes(r));

export const isQuickRoute = (pathname) => /^\/diesel\/?$/.test(String(pathname || ""));

// Database row -> the shape the duplicate rules (diesel_create_guard.js) read.
export const mapRequestRow = (r) => ({ id: r.id, indentNo: r.indent_no, truckNo: r.truck_no, pumpId: r.pump_id, status: r.status, loanAdded: !!r.loan_added,
  fullTank: r.full_tank === true, material: r.material || "", date: r.date, pin: r.pin, amount: +(r.amount || 0), dieselAmount: r.diesel_amount != null ? +r.diesel_amount : null, cashAmount: r.cash_amount != null ? +r.cash_amount : null });

// Same numbering as the full screen: highest number below 10000, plus one. rows = [{indent_no}]
export const nextIndentFrom = (rows) => {
  const nos = (rows || []).map((r) => +r.indent_no).filter((n) => Number.isFinite(n) && n < 10000);
  return nos.length ? Math.max(...nos) + 1 : 1;
};

// A 4-digit PIN different from every open PIN of this vehicle (same rule as the full screen).
export const pickPin = (rows, truckNo, rand = Math.random) => {
  const t = normTruck(truckNo);
  const used = new Set((rows || []).filter((r) => normTruck(r.truckNo ?? r.truck_no) === t && r.status === "open" && r.pin && r.pin !== "****").map((r) => r.pin));
  for (let i = 0; i < 100; i++) { const c = String(Math.floor(1000 + rand() * 9000)); if (!used.has(c)) return c; }
  return String(Math.floor(1000 + rand() * 9000));
};

// Same checks and wording as the full form. -> message or "".
export const validateRequest = ({ truck, diesel, cash, pumpId }) => {
  if (String(truck || "").trim().length < 6) return "Enter complete truck number (min 6 characters)";
  if (!(+diesel > 0)) return "Diesel amount is required and must be greater than ₹0";
  if (cash === "" || cash == null) return "Cash amount is required — enter 0 if no cash is being given";
  if (!pumpId) return "Select a Petrol Pump — it is mandatory for diesel requests";
  return "";
};

// Outstanding loan / shortage on the vehicle (columns of mye_vehicles). null when there is none.
export const deductionWarning = (v) => {
  if (!v) return null;
  const loanBal = Math.max(0, (+v.loan || 0) - (+v.loan_recovered || 0));
  const shortageBal = Math.max(0, (+v.shortage_owed || 0) - (+v.shortage_recovered || 0));
  if (loanBal <= 0 && shortageBal <= 0) return null;
  return { loanBal, shortageBal, loanDeduct: loanBal > 0 ? +v.deduct_per_trip || 0 : 0, shortageDeduct: shortageBal > 0 ? +v.shortage_deduct_per_trip || 0 : 0 };
};

// Sign-in on /diesel itself. Same rule as the main app's login screen: user name matched ignoring case, PIN exact, an inactive
// user cannot sign in. rows = mye_users rows that matched the typed name. Returns { user } or { error }.
export function loginFromRows(rows, pin) {
  const list = rows || [];
  const hit = list.find((u) => u.pin === pin && u.active !== false);
  if (hit) return { user: { id: hit.id, name: hit.name, username: hit.username, pin: hit.pin, role: hit.role, active: hit.active, createdAt: hit.created_at,
    assignedClients: hit.assigned_clients || [], assignedEmployeeId: hit.assigned_employee_id || "", assignedPumpId: hit.assigned_pump_id || "" } };
  return { error: list.find((u) => u.active !== false) ? "Wrong PIN. Try again." : "Username not found. Check spelling." };
}
