// ─── murum_tables.js — field maps for the mye_murum_* tables (pure, so scripts/murum_tables.test.mjs can check them) ───
// Same convention as the Husk maps in db.js: camelCase in the app, snake_case in the database, dates as text,
// ts = epoch ms used only to order rows made on the same date. Each map is built from its column list, so a column cannot be
// forgotten on one side only. The test compares every list with the migration SQL (supabase/migrations/2026_12_murum_module.sql).
const nz = v => { const x = +(v || 0); return Number.isFinite(x) ? x : 0; };
const camel = s => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());

// cols: "name active:b amount:n before:j" → text unless marked :n number, :b flag (default true, like the Husk "active"), :j json (null when empty)
function table(name, cols) {
  const list = cols.split(/\s+/).filter(Boolean).map(c => { const [col, t = "s"] = c.split(":"); return { col, key: camel(col), t }; });
  return {
    table: name,
    from: r => Object.fromEntries(list.map(({ col, key, t }) => [key,
      t === "n" ? nz(r[col]) : t === "b" ? r[col] !== false : t === "j" ? (r[col] ?? null) : (r[col] == null ? "" : r[col])])),
    to: o => Object.fromEntries(list.map(({ col, key, t }) => [col,
      t === "n" ? nz(o[key]) : t === "b" ? o[key] !== false : t === "j" ? (o[key] ?? null) : (o[key] == null ? "" : o[key])])),
  };
}

export const MURUM = {
  companies: table("mye_murum_companies", "id name contact active:b ts:n created_by created_at"),
  contracts: table("mye_murum_contracts", "id company_id name destination total_tons:n active:b ts:n created_by created_at"),
  payees: table("mye_murum_payees", "id name phone active:b ts:n created_by created_at"),
  sources: table("mye_murum_sources", "id name material_payee_id loading_payee_id royalty_payee_id active:b ts:n created_by created_at"),
  owners: table("mye_murum_owners", "id name phone active:b ts:n created_by created_at"),
  vehicles: table("mye_murum_vehicles", "id truck_no owner_id ts:n created_by created_at"),
  vehicleOwners: table("mye_murum_vehicle_owners", "id vehicle_id owner_id from_date to_date ts:n created_by"),
  rates: table("mye_murum_rates", "id kind contract_id source_id rate:n effective_from ts:n created_by created_at"),
  trips: table("mye_murum_trips", "id entry_date contract_id company_id source_id vehicle_id truck_no owner_id tons:n slip_no slip_image_path "
    + "company_rate:n owner_rate:n material_rate:n loading_rate:n royalty_rate:n "
    + "company_amount:n owner_amount:n material_amount:n loading_amount:n royalty_amount:n "
    + "material_payee_id loading_payee_id royalty_payee_id invoice_id note rates_missing entered_by entered_at edited_by edited_at ts:n"),
  payments: table("mye_murum_payments", "id kind date company_id owner_id vehicle_id payee_id head amount:n deduction:n deduction_reason mode reference note image_path created_by created_at ts:n"),
  paymentAllocs: table("mye_murum_payment_allocs", "id payment_id trip_id amount:n ts:n created_by"),
  dieselTrips: table("mye_murum_diesel_trips", "id request_id trip_id ts:n created_by"),
  invoices: table("mye_murum_invoices", "id company_id contract_id invoice_no invoice_date amount:n tons:n image_path note ts:n created_by created_at"),
  openings: table("mye_murum_openings", "id party_type party_id amount:n as_of note created_by ts:n"),
  changelog: table("mye_murum_changelog", "id ts:n at by table_name record_id action before:j after:j"),
};
export const MURUM_KEYS = Object.keys(MURUM);

// A murum diesel request as the ledgers need it (the cement screens use their own, larger mapper in db.js).
// confirmedAmount stays null when the pump amount is not known yet, so a full tank waiting for its amount is not charged as 0.
export const murumDieselFromDB = r => ({
  id: r.id, indentNo: r.indent_no, truckNo: r.truck_no || "", status: r.status || "", material: r.material || "",
  confirmedAmount: r.confirmed_amount != null ? +r.confirmed_amount : null, cashAmount: nz(r.cash_amount),
  confirmedAt: r.confirmed_at || "", date: r.date || "", fullTank: r.full_tank === true, createdAt: r.created_at || "",
  ts: Date.parse(String(r.created_at || "").replace(" ", "T")) || 0,
});
