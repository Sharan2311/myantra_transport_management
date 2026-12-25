// The database row for a NEW diesel request. A normal request starts "open" with nothing confirmed. A request created from a
// pump statement is the pump's own record that diesel WAS issued, so it is written as "confirmed" in the same single insert
// (never an open row first) — the database rule that blocks a new open request while a confirmed one exists must not apply to it.
export const dieselRequestInsertRow = (record) => {
  const confirmed = record.status === "confirmed";
  return {
    id: record.id,
    indent_no: record.indentNo,
    truck_no: record.truckNo,
    pump_id: record.pumpId || null,
    amount: record.amount || 0,
    diesel_amount: record.dieselAmount ?? null,
    cash_amount: record.cashAmount ?? null,
    requested_by: record.requestedBy || null,
    date: record.date,
    pin: record.pin,
    status: record.status || "open",
    confirmed_amount: confirmed ? (record.confirmedAmount ?? null) : null,
    confirmed_reason: confirmed ? (record.confirmedReason || null) : null,
    confirmed_at: confirmed ? (record.confirmedAt || null) : null,
    confirmed_by: confirmed ? (record.confirmedBy || null) : null,
    trip_id: null, lr_no: null,
    created_by: record.createdBy, created_at: record.createdAt,
    // written only for a full tank, so a project without the column keeps working for every normal request
    ...(record.fullTank ? { full_tank: true } : {}),
    // same for murum: cement rows never carry the column, so a project without it keeps working
    ...(String(record.material||"").trim().toLowerCase()==="murum" ? { material: "murum" } : {}),
  };
};
