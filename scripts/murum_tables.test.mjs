// Run: node scripts/murum_tables.test.mjs
// The field maps between the app and the 15 mye_murum_* tables. A column missing from a map would be silently dropped on save,
// so the maps are checked against the migration SQL itself and by a save -> load round trip.
import assert from "node:assert/strict";
import fs from "node:fs";
import { MURUM, MURUM_KEYS, murumDieselFromDB } from "../src/murum_tables.js";
import { murumDieselCharge, dieselChargeDate } from "../src/murum_logic.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

// every murum migration, in order (the first creates the tables, later ones may add columns)
const dir = new URL("../supabase/migrations/", import.meta.url);
const files = fs.readdirSync(dir).filter(f => /murum/.test(f)).sort();
const sql = files.map(f => fs.readFileSync(new URL(f, dir), "utf8")).join("\n");
function splitTop(s) {            // split on commas outside brackets and quotes
  const out = []; let d = 0, q = false, cur = "";
  for (const ch of s) {
    if (ch === "'") q = !q;
    if (!q && ch === "(") d++;
    if (!q && ch === ")") d--;
    if (!q && d === 0 && ch === ",") { out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}
function sqlColumns(table) {
  const m = new RegExp(`create table if not exists ${table} \\(([\\s\\S]*?)\\n\\);`).exec(sql);
  assert.ok(m, "table not found in SQL: " + table);
  const body = m[1].split("\n").map(l => l.replace(/--.*$/, "")).join("\n");
  const cols = splitTop(body).map(x => x.trim()).filter(Boolean).map(x => {
    const [name, type] = x.split(/\s+/);
    return { name, type: type.toLowerCase() };
  });
  for (const a of sql.matchAll(new RegExp(`alter table (?:public\\.)?${table} add column if not exists (\\w+) (\\w+)`, "g"))) cols.push({ name: a[1], type: a[2].toLowerCase() });
  return cols;
}

t("there is a map for every mye_murum table in the migration, and nothing extra", () => {
  const inSql = [...sql.matchAll(/create table if not exists (mye_murum_\w+)/g)].map(x => x[1]).sort();
  const inApp = MURUM_KEYS.map(k => MURUM[k].table).sort();
  assert.equal(inSql.length, 15);
  assert.deepEqual(inApp, inSql);
});

t("each map writes exactly the columns of its table (none missing, none unknown)", () => {
  for (const k of MURUM_KEYS) {
    const cols = sqlColumns(MURUM[k].table).map(c => c.name).sort();
    const written = Object.keys(MURUM[k].to(MURUM[k].from({}))).sort();
    assert.deepEqual(written, cols, k);
  }
});

t("numbers are written as numbers, text as text, flags as booleans, for every column", () => {
  for (const k of MURUM_KEYS) {
    const out = MURUM[k].to(MURUM[k].from({}));
    for (const c of sqlColumns(MURUM[k].table)) {
      const v = out[c.name];
      if (c.type === "numeric" || c.type === "bigint") assert.equal(typeof v, "number", `${k}.${c.name}`);
      else if (c.type === "boolean") assert.equal(typeof v, "boolean", `${k}.${c.name}`);
      else if (c.type === "jsonb") assert.ok(v === null, `${k}.${c.name}`);
      else assert.equal(typeof v, "string", `${k}.${c.name}`);
    }
  }
});

t("round trip: what is saved comes back the same (a trip with every field)", () => {
  const row = { id: "T1", entry_date: "2026-12-26", contract_id: "C1", company_id: "CO", source_id: "S1", vehicle_id: "V1", truck_no: "KA28AA3851", owner_id: "O1",
    tons: 40.25, slip_no: "S-9", slip_image_path: "a/b.jpg", company_rate: 297, owner_rate: 130, material_rate: 20, loading_rate: 20, royalty_rate: 5,
    company_amount: 11954.25, owner_amount: 5232.5, material_amount: 805, loading_amount: 805, royalty_amount: 201.25,
    material_payee_id: "P1", loading_payee_id: "P2", royalty_payee_id: "P3", invoice_id: "I1", note: "n", rates_missing: "royalty",
    entered_by: "Sharan", entered_at: "x", edited_by: "e", edited_at: "y", ts: 1766650000000 };
  const app = MURUM.trips.from(row);
  assert.equal(app.entryDate, "2026-12-26"); assert.equal(app.ownerAmount, 5232.5); assert.equal(app.materialPayeeId, "P1"); assert.equal(app.tons, 40.25);
  assert.deepEqual(MURUM.trips.to(app), row);
});

t("round trip for payments, rates, openings, links, and the change log (jsonb kept)", () => {
  const pay = { id: "P1", kind: "owner_paid", date: "2026-12-26", company_id: "", owner_id: "O1", vehicle_id: "V1", payee_id: "", head: "", amount: 1000, deduction: 0, deduction_reason: "", mode: "UPI", reference: "UTR1", note: "", image_path: "", created_by: "S", created_at: "t", ts: 5 };
  assert.deepEqual(MURUM.payments.to(MURUM.payments.from(pay)), pay);
  assert.equal(MURUM.payments.from(pay).deductionReason, "");
  const rate = { id: "R1", kind: "owner", contract_id: "C1", source_id: "", rate: 130, effective_from: "2026-12-25", ts: 1, created_by: "S", created_at: "t" };
  assert.deepEqual(MURUM.rates.to(MURUM.rates.from(rate)), rate);
  const link = { id: "L1", request_id: "D1", trip_id: "T1", ts: 1, created_by: "S" };
  assert.deepEqual(MURUM.dieselTrips.to(MURUM.dieselTrips.from(link)), link);
  const log = { id: "G1", ts: 1, at: "t", by: "S", table_name: "mye_murum_rates", record_id: "R1", action: "edit", before: { rate: 1 }, after: { rate: 2 } };
  assert.deepEqual(MURUM.changelog.to(MURUM.changelog.from(log)), log);
  const open = { id: "O1", party_type: "vehicle", party_id: "V1", amount: -400, as_of: "2026-12-25", note: "", created_by: "S", ts: 1 };
  assert.deepEqual(MURUM.openings.to(MURUM.openings.from(open)), open);
});

t("a missing or null value never becomes the text 'undefined' or NaN", () => {
  const o = MURUM.trips.to(MURUM.trips.from({ id: "X", tons: null, owner_amount: undefined, note: null }));
  assert.equal(o.tons, 0); assert.equal(o.owner_amount, 0); assert.equal(o.note, "");
  assert.equal(Object.values(o).some(v => v === undefined || Number.isNaN(v)), false);
});

t("the field names murum_logic.js reads are the ones the maps produce", () => {
  const trip = MURUM.trips.from({});
  for (const k of ["id", "entryDate", "companyId", "vehicleId", "truckNo", "ownerId", "sourceId", "tons", "ratesMissing", "ownerRate", "ownerAmount", "companyRate", "companyAmount", "materialAmount", "materialPayeeId", "loadingPayeeId", "royaltyPayeeId", "royaltyRate", "ts"]) assert.ok(k in trip, "trip." + k);
  const pay = MURUM.payments.from({});
  for (const k of ["kind", "date", "ownerId", "vehicleId", "payeeId", "head", "companyId", "amount", "deduction", "deductionReason", "mode", "reference", "note", "ts"]) assert.ok(k in pay, "payment." + k);
  const op = MURUM.openings.from({});
  for (const k of ["partyType", "partyId", "amount", "asOf", "ts"]) assert.ok(k in op, "opening." + k);
  const lk = MURUM.dieselTrips.from({});
  for (const k of ["requestId", "tripId"]) assert.ok(k in lk, "link." + k);
});

t("a murum diesel request read from the database feeds the ledger rules unchanged", () => {
  const row = { id: "D1", indent_no: 2501, truck_no: "KA28AA3851", status: "confirmed", material: "murum", confirmed_amount: "20000", cash_amount: 500,
    confirmed_at: "9/12/26, 2:00 pm", date: "2026-12-09", full_tank: false, created_at: "2026-12-09 08:00", pump_id: "P" };
  const r = murumDieselFromDB(row);
  assert.equal(r.indentNo, 2501); assert.equal(r.confirmedAmount, 20000); assert.equal(r.cashAmount, 500); assert.equal(r.material, "murum");
  assert.equal(murumDieselCharge(r), 20500);
  assert.equal(dieselChargeDate(r), "2026-12-09");
  assert.equal(murumDieselCharge(murumDieselFromDB({ ...row, status: "open" })), null);
  assert.equal(murumDieselCharge(murumDieselFromDB({ ...row, confirmed_amount: null, full_tank: true })), null);      // full tank waiting for its amount
  assert.equal(murumDieselFromDB({ ...row, confirmed_amount: null }).confirmedAmount, null);                           // unknown stays unknown, not 0
  assert.equal(murumDieselFromDB({ ...row, cash_amount: null }).cashAmount, 0);
});

console.log(`\n${n} tests passed`);
