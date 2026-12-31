// ─── db.js — all Supabase read/write operations ────────────────────────────
import { confirmError } from './diesel_full_tank.js';
import { supabase } from './supabase.js'
import { mergeVehicleForSave } from './vehicle_merge.js'
import { normalizeUtr, utrLikePattern } from './utr_check.js'
import { UTR_SOURCES, describeUses, keepExact } from './utr_anywhere.js'
import { dieselRequestInsertRow } from './diesel_insert_row.js'
import { MURUM, MURUM_KEYS, murumDieselFromDB } from './murum_tables.js'

const tripFromDB = r => ({
  id: r.id, type: r.type, lrNo: r.lr_no, diNo: r.di_no, truckNo: r.truck_no,
  assignedEmpId: r.assigned_emp_id||'',
  grNo: r.gr_no, consignee: r.consignee, from: r.from, to: r.to, grade: r.grade,
  client: r.client || 'Shree Cement Kodla',
  qty: +r.qty, bags: +r.bags, frRate: +r.fr_rate, givenRate: +r.given_rate,
  date: r.date, advance: +r.advance, shortage: +r.shortage, tafal: +r.tafal,
  shortageRecovery: +(r.shortage_recovery||0), loanRecovery: +(r.loan_recovery||0),
  dieselEstimate: +r.diesel_estimate, status: r.status, invoiceNo: r.invoice_no,
  paymentStatus: r.payment_status, driverSettled: r.driver_settled,
  settledBy: r.settled_by, netPaid: +r.net_paid, billedBy: r.billed_by,
  billedAt: r.billed_at, editedBy: r.edited_by, editedAt: r.edited_at,
  createdBy: r.created_by, createdAt: r.created_at,
  diLines: r.di_lines || [],
  dieselIndentNo: r.diesel_indent_no || "",
  // 2nd diesel indent on the same LR — owner-only, manual-only (never
  // auto-attached). See mkTrip() in App.jsx for the full field contract.
  dieselIndentNo2: r.diesel_indent_no_2 || "",
  dieselEstimate2: +(r.diesel_estimate_2||0),
  lr: r.lr || r.lr_no || "",
  truck: r.truck || r.truck_no || "",
  billedToShree: +(r.billed_to_shree||0),
  invoiceDate: r.invoice_date || "",
  paidAmount: +(r.paid_amount||0),
  paymentDate: r.payment_date || "",
  utr: r.utr_shree || "",
  shreeStatus: r.shree_status || "pending",
  shreeShortage: r.shree_shortage || null,
  frtRate: +(r.fr_rate||0),
  orderType: r.order_type || 'godown',
  grFilePath: r.gr_file_path || '',
  invoiceFilePath: r.invoice_file_path || '',
  mergedPdfPath: r.merged_pdf_path || '',
  receiptFilePath: r.receipt_file_path || '',
  receiptUploadedAt: r.receipt_uploaded_at || '',
  district: r.district || '',
  state: r.state || '',
  emailSentAt: r.email_sent_at || '',
  partyEmail: r.party_email || '',
  batchId: r.batch_id || '',
  sealedInvoicePath: r.sealed_invoice_path || '',
  cashEmpId: r.cash_emp_id || '',
  partyDriverPhone: r.party_driver_phone || '',
  salesOfficerPhone: r.sales_officer_phone || '',
  salesOfficerEmail: r.sales_officer_email || '',
  partyNumber: r.party_number || '',
  partyName: r.party_name || '',
  pouchBalance: +(r.pouch_balance || 0),
  pouchReleased: r.pouch_released || false,
  negCover: r.neg_cover || null,
  byEmpInclude: r.by_emp_include || false,
  grParticulars: r.gr_particulars || null,
  transporterName: r.transporter_name || '',
  noDieselConfirmed: r.no_diesel_confirmed || false,
  noDieselConfirmedBy: r.no_diesel_confirmed_by || '',
  noDieselConfirmedByName: r.no_diesel_confirmed_by_name || '',
  noDieselFor: r.no_diesel_for || '',
  noDieselAt: r.no_diesel_at || '',
  epodDone: r.epod_done || false,
  epodDoneBy: r.epod_done_by || '',
  epodDoneAt: r.epod_done_at || '',
  epodPouchDone: r.epod_pouch_done || false,
  epodPouchBy: r.epod_pouch_by || '',
  epodPouchAt: r.epod_pouch_at || '',
  readyForBilling: r.ready_for_billing || false,
  readyForBillingBy: r.ready_for_billing_by || '',
  readyForBillingAt: r.ready_for_billing_at || '',
  sentForBilling: r.sent_for_billing || false,
  sentForBillingBy: r.sent_for_billing_by || '',
  sentForBillingAt: r.sent_for_billing_at || '',
  billingRejectedBy: r.billing_rejected_by || '',
  billingRejectedAt: r.billing_rejected_at || '',
  billingRejectNote: r.billing_reject_note || '',
  // Set true the moment a diesel request attaches to this trip. Once
  // locked, only an owner-role edit may change or clear dieselIndentNo —
  // see saveEdit(). Closes a real bug: a non-owner's stale edit-sheet
  // state silently overwrote an already-attached indent back to empty.
  dieselIndentLocked: r.diesel_indent_locked || false,
  // Set true when a non-owner's save would result in a negative net pay
  // (calcNet(...).net < 0). The trip still saves with their submitted
  // values, but is frozen from further billing/diesel/settle actions and
  // hidden from non-owner edit until the owner approves it — either
  // as-is or by editing the numbers themselves. Owner saves are never
  // blocked by this, regardless of net.
  pendingApproval: r.pending_approval || false,
  pendingApprovalBy: r.pending_approval_by || '',
  pendingApprovalAt: r.pending_approval_at || '',
})
const tripToDB = t => ({
  id: t.id, type: t.type, lr_no: t.lrNo, di_no: t.diNo, truck_no: t.truckNo,
  assigned_emp_id: t.assignedEmpId||'',
  gr_no: t.grNo, consignee: t.consignee, from: t.from, to: t.to, grade: t.grade,
  client: t.client || 'Shree Cement Kodla',
  qty: t.qty, bags: t.bags, fr_rate: t.frRate, given_rate: t.givenRate,
  date: t.date, advance: t.advance, shortage: t.shortage, tafal: t.tafal,
  shortage_recovery: t.shortageRecovery||0, loan_recovery: t.loanRecovery||0,
  diesel_estimate: t.dieselEstimate, status: t.status, invoice_no: t.invoiceNo,
  payment_status: t.paymentStatus, driver_settled: t.driverSettled,
  settled_by: t.settledBy, net_paid: t.netPaid, billed_by: t.billedBy,
  billed_at: t.billedAt, edited_by: t.editedBy, edited_at: t.editedAt,
  created_by: t.createdBy, created_at: t.createdAt,
  di_lines: t.diLines || [],
  diesel_indent_no: t.dieselIndentNo || "",
  diesel_indent_no_2: t.dieselIndentNo2 || "",
  diesel_estimate_2: t.dieselEstimate2 || 0,
  lr: t.lr || t.lrNo || "",
  truck: t.truck || t.truckNo || "",
  billed_to_shree: t.billedToShree || 0,
  invoice_no_shree: t.invoiceNo || "",
  invoice_date: t.invoiceDate || "",
  paid_amount: t.paidAmount || 0,
  payment_date: t.paymentDate || "",
  utr_shree: t.utr || "",
  shree_status: t.shreeStatus || t.status || "pending",
  shree_shortage: t.shortage && typeof t.shortage === 'object' ? t.shortage : null,
  order_type: t.orderType || 'godown',
  gr_file_path: t.grFilePath || '',
  invoice_file_path: t.invoiceFilePath || '',
  merged_pdf_path: t.mergedPdfPath || '',
  receipt_file_path: t.receiptFilePath || '',
  receipt_uploaded_at: t.receiptUploadedAt || '',
  district: t.district || '',
  state: t.state || '',
  email_sent_at: t.emailSentAt || '',
  party_email: t.partyEmail || '',
  batch_id: t.batchId || '',
  sealed_invoice_path: t.sealedInvoicePath || '',
  cash_emp_id: t.cashEmpId || '',
  party_driver_phone: t.partyDriverPhone || '',
  sales_officer_phone: t.salesOfficerPhone || '',
  sales_officer_email: t.salesOfficerEmail || '',
  party_number: t.partyNumber || '',
  party_name: t.partyName || '',
  pouch_balance: t.pouchBalance || 0,
  pouch_released: t.pouchReleased || false,
  neg_cover: t.negCover || null,
  by_emp_include: t.byEmpInclude || false,
  gr_particulars: t.grParticulars || null,
  transporter_name: t.transporterName || '',
  no_diesel_confirmed: t.noDieselConfirmed || false,
  no_diesel_confirmed_by: t.noDieselConfirmedBy || '',
  no_diesel_confirmed_by_name: t.noDieselConfirmedByName || '',
  no_diesel_for: t.noDieselFor || '',
  no_diesel_at: t.noDieselAt || '',
  epod_done: t.epodDone || false,
  epod_done_by: t.epodDoneBy || '',
  epod_done_at: t.epodDoneAt || '',
  epod_pouch_done: t.epodPouchDone || false,
  epod_pouch_by: t.epodPouchBy || '',
  epod_pouch_at: t.epodPouchAt || '',
  ready_for_billing: t.readyForBilling || false,
  ready_for_billing_by: t.readyForBillingBy || '',
  ready_for_billing_at: t.readyForBillingAt || '',
  sent_for_billing: t.sentForBilling || false,
  sent_for_billing_by: t.sentForBillingBy || '',
  sent_for_billing_at: t.sentForBillingAt || '',
  billing_rejected_by: t.billingRejectedBy || '',
  billing_rejected_at: t.billingRejectedAt || '',
  billing_reject_note: t.billingRejectNote || '',
  diesel_indent_locked: t.dieselIndentLocked || false,
  pending_approval: t.pendingApproval || false,
  pending_approval_by: t.pendingApprovalBy || '',
  pending_approval_at: t.pendingApprovalAt || '',
})

const vehicleFromDB = r => ({
  id: r.id, truckNo: r.truck_no, ownerName: r.owner_name, phone: r.phone,
  accountNo: r.account_no||"", ifsc: r.ifsc||"",
  driverName: r.driver_name||"", driverPhone: r.driver_phone||"", driverLicense: r.driver_license||"",
  loan: +r.loan, loanRecovered: +r.loan_recovered, deductPerTrip: +r.deduct_per_trip,
  shortageDeductPerTrip: +(r.shortage_deduct_per_trip||0),
  tafalExempt: r.tafal_exempt, tafalOverride: r.tafal_override!=null ? +r.tafal_override : null,
  pouchExempt: r.pouch_exempt||false, pouchOverride: r.pouch_override!=null?+r.pouch_override:null, shortageOwed: +(r.shortage_owed||0),
  shortageRecovered: +(r.shortage_recovered||0), createdBy: r.created_by,
  loanTxns: r.loan_txns||[], shortageTxns: r.shortage_txns||[],
  accounts: r.accounts||[],
})
const vehicleToDB = v => ({
  id: v.id, truck_no: v.truckNo, owner_name: v.ownerName, phone: v.phone,
  account_no: v.accountNo||"", ifsc: v.ifsc||"",
  driver_name: v.driverName||"", driver_phone: v.driverPhone||"", driver_license: v.driverLicense||"",
  loan: v.loan, loan_recovered: v.loanRecovered, deduct_per_trip: v.deductPerTrip,
  shortage_deduct_per_trip: v.shortageDeductPerTrip||0,
  tafal_exempt: v.tafalExempt, tafal_override: v.tafalOverride!=null ? v.tafalOverride : null,
  pouch_exempt: v.pouchExempt||false, pouch_override: v.pouchOverride!=null&&v.pouchOverride!==""?+v.pouchOverride:null, shortage_owed: v.shortageOwed||0,
  shortage_recovered: v.shortageRecovered||0, created_by: v.createdBy,
  loan_txns: v.loanTxns||[], shortage_txns: v.shortageTxns||[],
  accounts: v.accounts||[],
})

const employeeFromDB = r => ({
  id: r.id, name: r.name, phone: r.phone, role: r.role,
  loan: +r.loan, loanRecovered: +r.loan_recovered,
  linkedTrucks: r.linked_trucks||[], createdBy: r.created_by,
  accounts: r.accounts||[],
  loanTxns: r.loan_txns||[],
  tafalExempt: r.tafal_exempt||false,
  pouchExempt: r.pouch_exempt||false,
  pouchAmount: r.pouch_amount!=null ? +r.pouch_amount : null,
  holdScope: r.hold_scope==='all' ? 'all' : 'party',
  ownTrucksOnly: r.own_trucks_only||false,
  pouchDeadlineEnforced: r.pouch_deadline_enforced !== false, // default true
})
const employeeToDB = e => ({
  id: e.id, name: e.name, phone: e.phone, role: e.role,
  loan: e.loan, loan_recovered: e.loanRecovered,
  linked_trucks: e.linkedTrucks||[], created_by: e.createdBy,
  accounts: e.accounts||[],
  loan_txns: e.loanTxns||[],
  tafal_exempt: e.tafalExempt||false,
  pouch_exempt: e.pouchExempt||false,
  pouch_amount: e.pouchAmount!=null && e.pouchAmount!=='' ? +e.pouchAmount : null,
  hold_scope: e.holdScope==='all' ? 'all' : 'party',
  own_trucks_only: e.ownTrucksOnly||false,
  pouch_deadline_enforced: e.pouchDeadlineEnforced !== false,
})

const paymentFromDB = r => ({
  id: r.id, invoiceNo: r.invoice_no, date: r.date, totalBill: +r.total_bill,
  tds: +r.tds, gstHold: +(r.gst_hold||r.hold||0), hold: +(r.gst_hold||r.hold||0),
  shortageTotal: +(r.shortage_total||0), shortageLines: r.shortage_lines||[],
  otherDeduct: +(r.other_deduct||0), otherDeductLabel: r.other_deduct_label||'',
  paid: +r.paid, utr: r.utr, createdBy: r.created_by, createdAt: r.created_at,
  totalPaid: +(r.total_paid||r.paid||0),
  totalBilled: +(r.total_billed||r.total_bill||0),
  tdsDeducted: +(r.tds_deducted||r.tds||0),
  holdAmount: +(r.hold_amount||r.gst_hold||r.hold||0),
  paymentDate: r.payment_date||r.date||"",
  invoices: r.invoices||[], shortages: r.shortages||[], penalties: r.penalties||[],
  expenses: r.expenses||[],
})
const paymentToDB = p => ({
  id: p.id, invoice_no: p.invoiceNo, date: p.date||p.paymentDate, total_bill: p.totalBill||p.totalBilled||0,
  tds: p.tds||p.tdsDeducted||0, gst_hold: p.gstHold||p.holdAmount||0, hold: p.gstHold||p.holdAmount||0,
  shortage_total: p.shortageTotal||0, shortage_lines: p.shortageLines||[],
  other_deduct: p.otherDeduct||0, other_deduct_label: p.otherDeductLabel||'',
  paid: p.paid||p.totalPaid||0, utr: p.utr, created_by: p.createdBy, created_at: p.createdAt,
  total_paid: p.totalPaid||p.paid||0, total_billed: p.totalBilled||p.totalBill||0,
  tds_deducted: p.tdsDeducted||p.tds||0, hold_amount: p.holdAmount||p.gstHold||0,
  payment_date: p.paymentDate||p.date||"",
  invoices: p.invoices||[], shortages: p.shortages||[], penalties: p.penalties||[],
  expenses: p.expenses||[],
})

const settlementFromDB = r => ({
  id: r.id, tripId: r.trip_id, date: r.date, truckNo: r.truck_no,
  lrNo: r.lr_no, grNo: r.gr_no, to: r.to, qty: +r.qty, givenRate: +r.given_rate,
  ownerName: r.owner_name, gross: +r.gross, tafal: +r.tafal,
  loanDeduct: +r.loan_deduct, diesel: +r.diesel, advance: +r.advance,
  shortage: +r.shortage, net: +r.net, notes: r.notes,
  settledBy: r.settled_by, settledAt: r.settled_at,
})
const settlementToDB = s => ({
  id: s.id, trip_id: s.tripId, date: s.date, truck_no: s.truckNo,
  lr_no: s.lrNo, gr_no: s.grNo, to: s.to, qty: s.qty, given_rate: s.givenRate,
  owner_name: s.ownerName, gross: s.gross, tafal: s.tafal,
  loan_deduct: s.loanDeduct, diesel: s.diesel, advance: s.advance,
  shortage: s.shortage, net: s.net, notes: s.notes,
  settled_by: s.settledBy, settled_at: s.settledAt,
})

const pumpFromDB = r => ({
  id: r.id, name: r.name, contact: r.contact, address: r.address,
  accountNo: r.account_no, ifsc: r.ifsc, createdBy: r.created_by,
})
const pumpToDB = p => ({
  id: p.id, name: p.name, contact: p.contact, address: p.address,
  account_no: p.accountNo, ifsc: p.ifsc, created_by: p.createdBy,
})

const indentFromDB = r => ({
  id: r.id, pumpId: r.pump_id, truckNo: r.truck_no, tripId: r.trip_id,
  indentNo: r.indent_no, date: r.date, litres: +r.litres,
  ratePerLitre: +r.rate_per_litre, amount: +r.amount,
  confirmed: r.confirmed, paid: r.paid, paidDate: r.paid_date,
  paidRef: r.paid_ref, createdBy: r.created_by, createdAt: r.created_at,
  unmatched: r.unmatched||false, truckMismatch: r.truck_mismatch||false,
  amountMismatch: r.amount_mismatch||false, indentMismatch: r.indent_mismatch||false,
  pumpTotal: +(r.pump_total||0), estDiesel: +(r.est_diesel||0),
  alertDismissed: r.alert_dismissed||false, dismissReason: r.dismiss_reason||"",
  dismissedBy: r.dismissed_by||"", dismissedAt: r.dismissed_at||"",
})
const indentToDB = i => ({
  id: i.id, pump_id: i.pumpId, truck_no: i.truckNo, trip_id: i.tripId||null,
  indent_no: i.indentNo, date: i.date, litres: i.litres,
  rate_per_litre: i.ratePerLitre, amount: i.amount,
  confirmed: i.confirmed, paid: i.paid, paid_date: i.paidDate||'',
  paid_ref: i.paidRef||'', created_by: i.createdBy, created_at: i.createdAt,
  unmatched: i.unmatched||false, truck_mismatch: i.truckMismatch||false,
  amount_mismatch: i.amountMismatch||false, indent_mismatch: i.indentMismatch||false,
  pump_total: i.pumpTotal||0, est_diesel: i.estDiesel||0,
  alert_dismissed: i.alertDismissed||false, dismiss_reason: i.dismissReason||"",
  dismissed_by: i.dismissedBy||"", dismissed_at: i.dismissedAt||"",
})

const driverPayFromDB = r => ({
  id: r.id, tripId: r.trip_id, truckNo: r.truck_no, lrNo: r.lr_no,
  amount: +r.amount, utr: r.utr, date: r.date, notes: r.notes,
  paidTo: r.paid_to||'',
  createdBy: r.created_by, createdAt: r.created_at,
  ...(r.save_id ? { saveId: r.save_id } : {}),
})
const driverPayToDB = p => ({
  id: p.id, trip_id: p.tripId, truck_no: p.truckNo, lr_no: p.lrNo,
  amount: p.amount, utr: p.utr, date: p.date, notes: p.notes,
  paid_to: p.paidTo||'',
  created_by: p.createdBy, created_at: p.createdAt,
  ...(p.saveId ? { save_id: p.saveId } : {}),   // never blank out a stored save id
})

const expenseFromDB = r => ({
  id: r.id, date: r.date, label: r.label, amount: +r.amount,
  category: r.category, source: r.source||'myantra', notes: r.notes, utr: r.utr||'',
  createdBy: r.created_by, createdAt: r.created_at,
})
const expenseToDB = e => ({
  id: e.id, date: e.date, label: e.label, amount: e.amount,
  category: e.category, source: e.source||'myantra', notes: e.notes||'', utr: e.utr||'',
  created_by: e.createdBy, created_at: e.createdAt,
})

const gypsumTripFromDB = r => ({
  id: r.id, date: r.date||'', truckNo: r.truck_no||'', driverName: r.driver_name||'',
  empId: r.emp_id||'', toCompany: r.to_company||'', invoiceNo: r.invoice_no||'',
  invoiceFilePath: r.invoice_file_path||'', qty: +r.qty||0, status: r.status||'not_billed',
  holdbackAmount: +r.holdback_amount||0, shortageAmount: +r.shortage_amount||0,
  shortageRecordedBy: r.shortage_recorded_by||'', shortageRecordedAt: r.shortage_recorded_at||'',
  settled: !!r.settled,
  createdBy: r.created_by||'', createdAt: r.created_at||'', updatedAt: r.updated_at||'',
})
const gypsumTripToDB = t => ({
  id: t.id, date: t.date||'', truck_no: t.truckNo||'', driver_name: t.driverName||'',
  emp_id: t.empId||'', to_company: t.toCompany||'', invoice_no: t.invoiceNo||'',
  invoice_file_path: t.invoiceFilePath||'', qty: t.qty||0, status: t.status||'not_billed',
  holdback_amount: t.holdbackAmount||0, shortage_amount: t.shortageAmount||0,
  shortage_recorded_by: t.shortageRecordedBy||'', shortage_recorded_at: t.shortageRecordedAt||'',
  settled: t.settled||false,
  created_by: t.createdBy||'', created_at: t.createdAt||'', updated_at: t.updatedAt||'',
})

const gypsumPaymentFromDB = r => ({
  id: r.id, empId: r.emp_id||'', driverName: r.driver_name||'', amount: +r.amount||0,
  utr: r.utr||'', tripIds: r.trip_ids||[], note: r.note||'',
  paidBy: r.paid_by||'', paidAt: r.paid_at||'',
})
const gypsumPaymentToDB = p => ({
  id: p.id, emp_id: p.empId||'', driver_name: p.driverName||'', amount: p.amount||0,
  utr: p.utr||'', trip_ids: p.tripIds||[], note: p.note||'',
  paid_by: p.paidBy||'', paid_at: p.paidAt||'',
})

// Rate audit trails — every entry is a permanent historical record, never
// edited/overwritten. "Setting a new rate" means inserting a new row with
// its own effective_from date; the trip-time lookup (rateEffectiveOn, in
// App.jsx) finds whichever entry was active on a given date.
const gypsumShreeRateFromDB = r => ({
  id: r.id, company: r.company||'', rate: +r.rate||0, effectiveFrom: r.effective_from||'',
  setBy: r.set_by||'', setAt: r.set_at||'',
})
const gypsumShreeRateToDB = r => ({
  id: r.id, company: r.company||'', rate: r.rate||0, effective_from: r.effectiveFrom||'',
  set_by: r.setBy||'', set_at: r.setAt||'',
})
const gypsumDriverRateFromDB = r => ({
  id: r.id, rate: +r.rate||0, effectiveFrom: r.effective_from||'',
  setBy: r.set_by||'', setAt: r.set_at||'',
})
const gypsumDriverRateToDB = r => ({
  id: r.id, rate: r.rate||0, effective_from: r.effectiveFrom||'',
  set_by: r.setBy||'', set_at: r.setAt||'',
})

const gstFromDB = r => ({
  id: r.id, date: r.date, invoiceRef: r.invoice_ref, amount: +r.amount,
  utr: r.utr, notes: r.notes, createdBy: r.created_by, createdAt: r.created_at,
})
const gstToDB = g => ({
  id: g.id, date: g.date, invoice_ref: g.invoiceRef, amount: g.amount,
  utr: g.utr, notes: g.notes||'', created_by: g.createdBy, created_at: g.createdAt,
})

// ── Cash Transfers (employee wallet) ─────────────────────────────────────────
const cashTransferFromDB = r => ({
  id: r.id, empId: r.emp_id, amount: +r.amount,
  date: r.date, note: r.note||'', lrNo: r.lr_no||'', tripId: r.trip_id||'',
  utr: r.utr||'', type: r.type||'transfer', ref: r.ref||'',
  createdBy: r.created_by, createdAt: r.created_at,
})
const cashTransferToDB = t => ({
  id: t.id, emp_id: t.empId, amount: t.amount,
  date: t.date, note: t.note||'', lr_no: t.lrNo||'', trip_id: t.tripId||null,
  utr: t.utr||'', type: t.type||'transfer', ref: t.ref||'',
  created_by: t.createdBy, created_at: t.createdAt,
})

const activityFromDB = r => ({
  id: r.id, user: r.user, role: r.role,
  action: r.action, detail: r.detail, time: r.time,
})
const activityToDB = a => ({
  id: a.id, user: a.user, role: a.role,
  action: a.action, detail: a.detail, time: a.time,
})

const userFromDB = r => ({
  id: r.id, name: r.name, username: r.username, pin: r.pin,
  role: r.role, active: r.active, createdAt: r.created_at,
  assignedClients: r.assigned_clients || [],
  assignedEmployeeId: r.assigned_employee_id || '',
  assignedPumpId: r.assigned_pump_id || '',
})
const userToDB = u => ({
  id: u.id, name: u.name, username: u.username, pin: u.pin,
  role: u.role, active: u.active, created_at: u.createdAt,
  assigned_clients: u.assignedClients || [],
  assigned_employee_id: u.assignedEmployeeId || '',
  assigned_pump_id: u.assignedPumpId || '',
})

const pumpPaymentFromDB = r => ({
  id: r.id, pumpId: r.pump_id, amount: +(r.amount||0),
  utr: r.utr||"", date: r.date||"", note: r.note||"",
  createdBy: r.created_by, createdAt: r.created_at,
})
const pumpPaymentToDB = p => ({
  id: p.id, pump_id: p.pumpId, amount: p.amount,
  utr: p.utr||"", date: p.date||"", note: p.note||"",
  created_by: p.createdBy, created_at: p.createdAt,
})

// ── Retry helper — exponential backoff, 3 attempts ───────────────────────────
const sleep = ms => new Promise(r => setTimeout(r, ms));
const withRetry = async (fn, retries = 3, baseDelay = 800) => {
  for (let i = 0; i < retries; i++) {
    try { return await fn(); }
    catch (e) {
      const last = i === retries - 1;
      if (last) throw e;
      const delay = baseDelay * Math.pow(2, i); // 800ms, 1600ms, 3200ms
      console.warn(`[DB] Retry ${i + 1}/${retries - 1} after ${delay}ms — ${e.message}`);
      await sleep(delay);
    }
  }
};

// Supabase/PostgREST caps any single request at 1000 rows by default — a plain
// select('*') on a table with more rows than that silently returns only the
// first 1000 (per the query's sort order), with NO error. `fetchPaginated` pages
// through in 1000-row chunks so every row actually gets returned regardless of
// table size. `buildQuery` must return a FRESH query builder each call (select/
// filters/order already applied, but no .range()), since a builder can only be
// awaited once.
const PAGE_SIZE = 1000;
const fetchPaginated = async (buildQuery) => {
  let all = [];
  let from = 0;
  while (true) {
    const { data, error } = await buildQuery().range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all = all.concat(data);
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return all;
};

const fetchAll = (table, fromDB) => withRetry(async () => {
  const data = await fetchPaginated(() => supabase.from(table).select('*').order('id'));
  return (data||[]).map(fromDB)
});

// Loads the FULL table (paginated), ordered by date desc.
// NOTE: this used to be a date-limited fetch (only last N days). That cutoff
// was removed because several screens compute running/cumulative financial
// balances (employee wallet balance, pump pending balance, etc.) from these
// tables with no opening-balance carry-forward — silently dropping
// transactions older than the cutoff produced WRONG balances, not just an
// incomplete "recent activity" view. Kept the name/signature so all existing
// call sites work unchanged; the `days` param is now ignored.
const fetchRecent = (table, fromDB, dateCol='date', _days) => withRetry(async () => {
  const data = await fetchPaginated(() => supabase.from(table).select('*')
    .order(dateCol, { ascending: false }));
  return (data||[]).map(fromDB)
});
const upsertOne = async (table, toDB, record) => {
  const { error } = await supabase.from(table).upsert(toDB(record), { onConflict: 'id' })
  if (error) throw error
}
const deleteOne = async (table, id) => {
  const { error } = await supabase.from(table).delete().eq('id', id)
  if (error) throw error
}

// ── Party contacts & District officers lookup ──────────────────────────────────
const partyContactFromDB = r => ({
  id: r.id, partyName: r.party_name, phone: r.phone,
  district: r.district, state: r.state, pincode: r.pincode,
});
const districtOfficerFromDB = r => ({
  id: r.id, district: r.district, state: r.state,
  salesOfficerPhone: r.sales_officer_phone, salesOfficerEmail: r.sales_officer_email,
});

// What this phone knew of each vehicle's loan/shortage entries when it last loaded or saved it (see vehicle_merge.js)
const vehicleBase = new Map()
const noteVehicleBase = v => vehicleBase.set(v.id, { loan: new Set((v.loanTxns || []).map(x => x.id)), shortage: new Set((v.shortageTxns || []).map(x => x.id)) })

export const DB = {
  getUsers:       () => fetchAll('mye_users', userFromDB),
  saveUser:       u  => upsertOne('mye_users', userToDB, u),
  deleteUser:     id => deleteOne('mye_users', id),

  // By default loads last 90 days only — pass fromDate=null to load all
  getTrips: async (fromDate) => {
    // No date cutoff — a partial trip load silently broke invoice billing
    // (trips outside the window simply weren't in the array being mapped
    // over, with no error). Always load everything; `fromDate` param kept
    // for signature compatibility but no longer used to restrict rows.
    const data = await fetchPaginated(() => {
      let q = supabase.from('mye_trips').select('*').order('date', {ascending: false}).order('id');
      return q;
    });
    const trips = (data||[]).map(tripFromDB);
    // Also fetch clinker placeholder trips (they have DD-MM-YYYY dates that fail the cutoff filter)
    const clinkerData = await fetchPaginated(() => supabase
      .from('mye_trips')
      .select('*')
      .like('batch_id', 'CLINKER-PREVFY-%'));
    if (clinkerData) {
      const existingIds = new Set(trips.map(t => t.id));
      const clinkerTrips = clinkerData.map(tripFromDB).filter(t => !existingIds.has(t.id));
      return [...trips, ...clinkerTrips];
    }
    return trips;
  },
  // Shortage debits already in the app, read straight from the database. Kept apart from getVehicles on purpose: that one also
  // records what this phone knows about each vehicle, which decides what a later save may leave out. Errors are thrown.
  getBookedDebits: async () => {
    const [v, a] = await Promise.all([
      fetchPaginated(() => supabase.from('mye_vehicles').select('id,truck_no,shortage_txns').order('id')),
      fetchPaginated(() => supabase.from('mye_action_items').select('id,type,status,amount,note').eq('type', 'unassigned_shortage').order('id')),
    ]);
    return {
      vehicles: v.map(r => ({ truckNo: r.truck_no, shortageTxns: r.shortage_txns || [] })),
      actionItems: a.map(r => ({ type: r.type, status: r.status || 'open', amount: +(r.amount || 0), note: r.note || '' })),
    };
  },
  // Which of these DI numbers already have a trip, whatever the user's role shows him. Throws if the check fails.
  findTripDis: async (dis) => {
    const found = new Set();
    for (let i = 0; i < dis.length; i += 40) {
      const part = dis.slice(i, i + 40).filter(d => /^\d{10}$/.test(d));
      if (part.length === 0) continue;
      const { data, error } = await supabase.from('mye_trips').select('di_no').or(part.map(d => `di_no.ilike.*${d}*`).join(','));
      if (error) throw new Error('Could not check which GRs already have a trip: ' + error.message);
      const have = new Set((data||[]).flatMap(r => String(r.di_no||'').split('+').map(s => s.trim())));
      part.forEach(d => { if (have.has(d)) found.add(d); });
    }
    return found;
  },
  getTripsAll: async () => {
    const data = await fetchPaginated(() => supabase.from('mye_trips').select('*').order('date', {ascending: false}).order('id'));
    return (data||[]).map(tripFromDB);
  },
  saveTrip:       async t => {
    try { await upsertOne('mye_trips', tripToDB, t) }
    catch (e) {
      // DB trigger trg_trips_dup_di_guard raises 'duplicate_di: DI x already exists on LR y'
      const m = /duplicate_di: DI (\S+) already exists on LR (\S+)/.exec(e?.message || '')
      if (m) { const err = new Error(`DI ${m[1]} is already used on LR ${m[2]} — this trip was NOT saved.`); err.duplicateDI = true; throw err }
      throw e
    }
  },

  // Atomic insert that checks for duplicate DI numbers before saving
  // Returns {success, error, duplicateDI} 
  saveTripSafe: async (t) => {
    // DI and GR are mandatory for every trip — a trip saved with either
    // missing breaks duplicate detection entirely (see the empty-DI bug).
    // Enforced HERE, in the data layer, so every save path (single scan,
    // batch scan, multi-DI merge, manual entry) is covered by one check
    // instead of relying on every UI entry point remembering to validate.
    const hasDI = (t.diNo||'').trim() || (t.diLines||[]).some(d=>(d.diNo||'').trim());
    const hasGR = (t.grNo||'').trim() || (t.diLines||[]).some(d=>(d.grNo||'').trim());
    if(!hasDI || !hasGR) {
      return { success: false, missingRequired: true, missingDI: !hasDI, missingGR: !hasGR };
    }

    // Extract all DI numbers from this trip
    const diNos = [];
    if(t.diLines && t.diLines.length > 0) {
      t.diLines.forEach(d => { if(d.diNo) diNos.push(d.diNo.trim()); });
    } else if(t.diNo) {
      t.diNo.split('+').map(s=>s.trim()).filter(Boolean).forEach(d=>diNos.push(d));
    }

    if(diNos.length > 0) {
      // Check each DI number against existing trips
      // Use simple ilike pattern to handle "DI alone" and "DI + otherDI" cases
      for(const diNo of diNos) {
        const { data: existing, error: qErr } = await supabase
          .from('mye_trips')
          .select('id, lr_no, di_no, truck_no')
          .ilike('di_no', `%${diNo}%`)
          .limit(5);

        if(qErr) {
          console.warn('DI check query error:', qErr.message);
          // Don't block save if check fails — just proceed
        } else if(existing && existing.length > 0) {
          // Verify it's actually this DI (not a partial match like 900338 inside 9003380000)
          const realDup = existing.find(row => {
            const parts = (row.di_no||'').split('+').map(s=>s.trim());
            return parts.includes(diNo);
          });
          if(realDup) {
            return {
              success: false,
              duplicateDI: diNo,
              existingLR: realDup.lr_no,
              existingTruck: realDup.truck_no,
            };
          }
        }
      }
    }

    // No duplicates found — safe to insert
    const { error } = await supabase.from('mye_trips').upsert(tripToDB(t));
    if(error) throw error;
    return { success: true };
  },
  deleteTrip:     id => deleteOne('mye_trips', id),
  saveManyTrips:  async (trips) => {
    const { error } = await supabase.from('mye_trips').upsert(trips.map(tripToDB))
    if (error) throw error
  },

  getVehicles:    async () => { const rows = await fetchAll('mye_vehicles', vehicleFromDB); (rows||[]).forEach(noteVehicleBase); return rows },
  // Saving a vehicle (1) keeps loan/shortage entries another device added since this phone loaded it, and (2) reads the row back
  // to make sure every entry really is in the database — a save that did not stick is an ERROR, never silent.
  saveVehicle: async v => {
    let toSave = v, kept = []
    try {
      const { data: cur, error: curErr } = await supabase.from('mye_vehicles').select('*').eq('id', v.id).maybeSingle()
      if (!curErr && cur) { const r = mergeVehicleForSave(v, vehicleFromDB(cur), vehicleBase.get(v.id)); toSave = r.vehicle; kept = r.kept }
    } catch (e) { /* could not read the current row: fall through to the plain save, the read-back below still checks it */ }
    const { data: back, error } = await supabase.from('mye_vehicles').upsert(vehicleToDB(toSave), { onConflict: 'id' }).select().maybeSingle()
    if (error) throw error
    const ids = x => new Set((x || []).map(t => t.id))
    const have = ids(back?.loan_txns), haveS = ids(back?.shortage_txns)
    const missing = [...ids(toSave.loanTxns)].filter(i => !have.has(i)).length + [...ids(toSave.shortageTxns)].filter(i => !haveS.has(i)).length
    if (!back || missing > 0) throw new Error(`Vehicle ${v.truckNo} was NOT saved correctly (${back ? missing + ' loan/shortage entr' + (missing === 1 ? 'y' : 'ies') + ' missing after saving' : 'no row came back'}). Reload and check before doing anything else.`)
    noteVehicleBase(toSave)
    if (kept.length && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('mye-save-notice', { detail: { message: `Vehicle ${v.truckNo}: ${kept.length} loan/shortage entr${kept.length === 1 ? 'y' : 'ies'} added from another device ${kept.length === 1 ? 'was' : 'were'} kept (₹${kept.reduce((s, k) => s + (+k.txn.amount || 0), 0).toLocaleString('en-IN')}). Reload to see ${kept.length === 1 ? 'it' : 'them'}.` } }))
    return toSave
  },
  deleteVehicle:  id => deleteOne('mye_vehicles', id),

  getEmployees:   () => fetchAll('mye_employees', employeeFromDB),
  saveEmployee:   e  => upsertOne('mye_employees', employeeToDB, e),
  deleteEmployee: id => deleteOne('mye_employees', id),

  getPayments:    () => fetchRecent('mye_payments', paymentFromDB, 'payment_date'),
  savePayment:    p  => upsertOne('mye_payments', paymentToDB, p),
  deletePayment:  id => deleteOne('mye_payments', id),

  getSettlements: () => fetchRecent('mye_settlements', settlementFromDB, 'date'),
  saveSettlement: s  => upsertOne('mye_settlements', settlementToDB, s),

  getPumps:          () => fetchAll('mye_pumps', pumpFromDB),
  savePump:          p  => upsertOne('mye_pumps', pumpToDB, p),

  getPumpPayments: async () => {
    try { return await fetchRecent('mye_pump_payments', pumpPaymentFromDB, 'date'); }
    catch(e) { console.warn('mye_pump_payments not ready:', e.message); return []; }
  },
  savePumpPayment:   p  => upsertOne('mye_pump_payments', pumpPaymentToDB, p),
  deletePumpPayment: id => deleteOne('mye_pump_payments', id),

  getIndents:      () => fetchRecent('mye_indents', indentFromDB, 'date'),
  saveIndent:      i  => upsertOne('mye_indents', indentToDB, i),
  deleteIndent:    id => deleteOne('mye_indents', id),
  saveManyIndents: async (indents) => {
    const { error } = await supabase.from('mye_indents').upsert(indents.map(indentToDB))
    if (error) throw error
  },

  getDriverPays:   () => fetchRecent('mye_driver_payments', driverPayFromDB, 'date'),
  saveDriverPay:   p  => upsertOne('mye_driver_payments', driverPayToDB, p),
  // All lines of one payment save in a single statement: the database accepts all of them or none.
  saveDriverPayBatch: async (list) => {
    if (!list?.length) return
    const { error } = await supabase.from('mye_driver_payments').upsert(list.map(driverPayToDB), { onConflict: 'id' })
    if (error) throw error
  },
  deleteDriverPay: id => deleteOne('mye_driver_payments', id),
  // Every saved payment with this reference (case / spaces ignored) — straight from the database, not the screen's
  // (recent-only) list. Throws if the lookup fails: the caller must then NOT save.
  findDriverPaysByUtr: async (utr) => {
    const pat = utrLikePattern(utr); if (!pat) return []
    const { data, error } = await supabase.from('mye_driver_payments').select('*').ilike('utr', pat).limit(200)
    if (error) throw error
    return (data || []).map(driverPayFromDB).filter(p => normalizeUtr(p.utr) === normalizeUtr(utr))
  },

  // Everywhere this payment reference is already used (driver, pump, expense, gypsum, wallet, husk), straight from the
  // database. Throws if any lookup fails: the caller must then NOT save. skipTables = tables the caller checks itself.
  findUtrUses: async (utr, { skipTables = [], ignoreIds = [] } = {}) => {
    const pat = utrLikePattern(utr); if (!pat) return []
    const ign = new Set(ignoreIds)
    const found = await Promise.all(UTR_SOURCES.filter(s => !skipTables.includes(s.table)).map(async s => {
      const { data, error } = await supabase.from(s.table).select('*').ilike(s.col, pat).limit(50)
      if (error) throw error
      return keepExact(utr, s, data, ign).map(row => ({ source: s, row }))
    }))
    return describeUses(found.flat())
  },

  getExpenses:     () => fetchRecent('mye_expenses', expenseFromDB, 'date'),
  saveExpense:     e  => upsertOne('mye_expenses', expenseToDB, e),
  deleteExpense:   id => deleteOne('mye_expenses', id),

  getGypsumTrips:    () => fetchRecent('mye_gypsum_trips', gypsumTripFromDB, 'date'),
  saveGypsumTrip:    t  => upsertOne('mye_gypsum_trips', gypsumTripToDB, t),
  deleteGypsumTrip:  id => deleteOne('mye_gypsum_trips', id),
  getGypsumPayments:  () => fetchRecent('mye_gypsum_payments', gypsumPaymentFromDB, 'paid_at'),
  saveGypsumPayment:  p  => upsertOne('mye_gypsum_payments', gypsumPaymentToDB, p),
  deleteGypsumPayment:id => deleteOne('mye_gypsum_payments', id),
  getGypsumShreeRates:   () => fetchRecent('mye_gypsum_shree_rates', gypsumShreeRateFromDB, 'effective_from'),
  saveGypsumShreeRate:   r  => upsertOne('mye_gypsum_shree_rates', gypsumShreeRateToDB, r),
  getGypsumDriverRates:  () => fetchRecent('mye_gypsum_driver_rates', gypsumDriverRateFromDB, 'effective_from'),
  saveGypsumDriverRate:  r  => upsertOne('mye_gypsum_driver_rates', gypsumDriverRateToDB, r),

  getGstReleases:  () => fetchRecent('mye_gst_releases', gstFromDB, 'date'),
  saveGstRelease:  g  => upsertOne('mye_gst_releases', gstToDB, g),
  deleteGstRelease:id => deleteOne('mye_gst_releases', id),

  // Cash Transfers — employee wallet (credits + advance deductions)
  getCashTransfers: async () => {
    try { return await fetchRecent('mye_cash_transfers', cashTransferFromDB, 'date'); }
    catch(e) { console.warn('mye_cash_transfers not ready:', e.message); return []; }
  },
  saveCashTransfer:   t  => upsertOne('mye_cash_transfers', cashTransferToDB, t),
  deleteCashTransfer: id => deleteOne('mye_cash_transfers', id),

  // Diesel Requests
  // Eligible trips for a vehicle (LR, date, DI, qty only — no money) so the pump phone can offer a choice without loading trips.
  getDieselCandidateTrips: async (truckNo) => {
    const { data, error } = await supabase.rpc('diesel_candidate_trips', { p_truck: truckNo });
    if (error) throw error;
    return (data||[]).map(x => ({ id: x.trip_id, lrNo: x.lr_no, date: x.trip_date, diNo: x.di_no, qty: +x.qty||0 }));
  },
  getDieselRequests: async () => {
    try {
      // Was a plain select('*') with no pagination — Supabase/PostgREST caps
      // that at 1000 rows silently, no error. With 1130+ rows in this table,
      // roughly the last 130 by sort order were never being fetched into the
      // app at all (confirmed: indent #1111, status "attached", landed at
      // row 1027 under this exact sort — invisible everywhere, not a display
      // bug). fetchPaginated pages through in 1000-row chunks; .order('id')
      // added as a tiebreaker since created_at is free text with likely ties,
      // and .range()-based pagination needs a fully deterministic order to
      // avoid skipping/duplicating rows across pages.
      const data = await fetchPaginated(() => supabase.from('mye_diesel_requests').select('*').order('created_at', {ascending:false}).order('id'));
      return (data||[]).map(r => ({
        id: r.id,
        indentNo: r.indent_no,
        truckNo: r.truck_no,
        pumpId: r.pump_id,
        amount: +(r.amount||0),
        dieselAmount: r.diesel_amount!=null ? +(r.diesel_amount) : null,
        cashAmount: r.cash_amount!=null ? +(r.cash_amount) : null,
        requestedBy: r.requested_by||'',
        date: r.date,
        pin: r.pin,
        status: r.status,
        confirmedAmount: r.confirmed_amount!=null ? +(r.confirmed_amount) : null,
        confirmedReason: r.confirmed_reason,
        confirmedAt: r.confirmed_at,
        confirmedBy: r.confirmed_by||'',
        tripId: r.trip_id,
        lrNo: r.lr_no,
        createdBy: r.created_by,
        createdAt: r.created_at,
        // Receipt-scan confirmation fields (additive — see 2026_07_diesel_receipt_confirmation.sql)
        receiptNo: r.receipt_no||'',
        receiptImagePath: r.receipt_image_path||'',
        extractedVehicleNo: r.extracted_vehicle_no||'',
        extractedAmount: r.extracted_amount!=null ? +(r.extracted_amount) : null,
        extractedDate: r.extracted_date||'',
        extractedPumpName: r.extracted_pump_name||'',
        extractedNozzle: r.extracted_nozzle||'',
        vehicleMismatch: r.vehicle_mismatch||false,
        pumpMismatch: r.pump_mismatch||false,
        dateMismatch: r.date_mismatch||false,
        confirmationMethod: r.confirmation_method||'',
        reviewedBy: r.reviewed_by||'',
        reviewedAt: r.reviewed_at||'',
        rejectedReason: r.rejected_reason||'',
        rejectedBy: r.rejected_by||'',
        rejectedAt: r.rejected_at||'',
        // Owner's manual daily verification — separate from the automated
        // confirmation/attachment status above. This is a human sign-off
        // ("I personally checked this request's attachment and amount"),
        // one-time and permanent once set.
        ownerVerified: r.owner_verified||false,
        ownerVerifiedBy: r.owner_verified_by||'',
        ownerVerifiedAt: r.owner_verified_at||'',
        // Free-text note the owner can attach to a request for anything
        // that doesn't fit a structured field — e.g. "raised on wrong pump,
        // corrected" or "driver confirmed by phone".
        remark: r.remark||'',
        loanAdded: r.loan_added===true,
        noAutoAttach: r.no_auto_attach===true,
        chosenTripId: r.chosen_trip_id||'',
        loanAddedAmount: r.loan_added_amount!=null ? +(r.loan_added_amount) : null,
        loanAddedBy: r.loan_added_by||'',
        loanAddedAt: r.loan_added_at||'',
        fullTank: r.full_tank===true,
        material: r.material||'',
      }));
    } catch(e) { console.warn('mye_diesel_requests not ready:', e.message); return []; }
  },
  // Atomically claims an indent number, retrying with a fresh one if a
  // concurrent request already took it. The unique constraint on indent_no
  // (see 2026-07-23_diesel_indent_unique_constraint.sql) is what actually
  // makes this safe — client-side "max+1" computation alone can't prevent
  // two near-simultaneous creations from picking the same number. This is
  // a separate function from saveDieselRequest because that one silently
  // swallows any "duplicate key" error (for its own id-conflict handling),
  // which would also hide indent_no violations we need to see and react to.
  createDieselRequestSafe: async (buildRecord, startingIndentNo, maxAttempts = 5) => {
    let indentNo = startingIndentNo;
    for(let attempt = 0; attempt < maxAttempts; attempt++) {
      const record = buildRecord(indentNo);
      const dbRow = dieselRequestInsertRow(record);
      let error = null;
      try { ({ error } = await supabase.from('mye_diesel_requests').insert(dbRow)); }
      catch(e) { error = { message: String(e?.message || e), code: 'NETWORK' }; }
      if(!error) return { success: true, record, attempts: attempt+1 };
      // The reply may have been lost (or this is a repeat of the same form) while the row WAS saved under this id —
      // look it up before reporting a failure, so one filled form never turns into two requests.
      try {
        const { data: existing } = await supabase.from('mye_diesel_requests').select('id,indent_no').eq('id', record.id).maybeSingle();
        if(existing) return { success: true, record: { ...record, indentNo: existing.indent_no }, attempts: attempt+1, alreadySaved: true };
      } catch(_) { /* could not verify — fall through and report the original error */ }
      // 23505 = unique_violation. Only retry if it's specifically the
      // indent_no constraint — any other error should surface immediately.
      const isIndentConflict = error.code === '23505' && (error.message||'').includes('indent_no');
      if(!isIndentConflict) return { success: false, error: error.message };
      // Someone else claimed this number between our read and our insert —
      // bump past whatever's now the highest known indent_no and try again.
      const { data: latest } = await supabase.from('mye_diesel_requests')
        .select('indent_no').order('indent_no', { ascending: false }).limit(1);
      const latestNo = latest && latest[0] ? Number(latest[0].indent_no) : indentNo;
      indentNo = Math.max(indentNo, latestNo) + 1;
    }
    return { success: false, error: `Could not claim a unique indent number after ${maxAttempts} attempts — try again.` };
  },
  saveDieselRequest: async (r) => {
    // A full tank has no real amount until one is entered: it may stay open, but never be confirmed / attached without it.
    if (r.fullTank && r.status && r.status !== 'open' && r.status !== 'rejected') {
      const msg = confirmError(r, r.confirmedAmount); if (msg) throw new Error(msg);
    }
    const { error } = await supabase.from('mye_diesel_requests').upsert({
      id: r.id,
      indent_no: r.indentNo,
      truck_no: r.truckNo,
      pump_id: r.pumpId||null,
      amount: r.amount||0,
      diesel_amount: r.dieselAmount??null,
      cash_amount: r.cashAmount??null,
      requested_by: r.requestedBy||null,
      date: r.date,
      pin: r.pin,
      status: r.status||'open',
      confirmed_amount: r.confirmedAmount??null,
      confirmed_reason: r.confirmedReason||null,
      confirmed_at: r.confirmedAt||null,
      confirmed_by: r.confirmedBy||null,
      trip_id: r.tripId||null,
      lr_no: r.lrNo||null,
      created_by: r.createdBy,
      created_at: r.createdAt,
      // Receipt-scan confirmation fields
      receipt_no: r.receiptNo||null,
      receipt_image_path: r.receiptImagePath||null,
      extracted_vehicle_no: r.extractedVehicleNo||null,
      extracted_amount: r.extractedAmount??null,
      extracted_date: r.extractedDate||null,
      extracted_pump_name: r.extractedPumpName||null,
      extracted_nozzle: r.extractedNozzle||null,
      vehicle_mismatch: r.vehicleMismatch||false,
      pump_mismatch: r.pumpMismatch||false,
      date_mismatch: r.dateMismatch||false,
      confirmation_method: r.confirmationMethod||null,
      reviewed_by: r.reviewedBy||null,
      reviewed_at: r.reviewedAt||null,
      rejected_reason: r.rejectedReason||null,
      rejected_by: r.rejectedBy||null,
      rejected_at: r.rejectedAt||null,
      owner_verified: r.ownerVerified||false,
      owner_verified_by: r.ownerVerifiedBy||'',
      owner_verified_at: r.ownerVerifiedAt||'',
      remark: r.remark||'',
      loan_added: r.loanAdded===true,
      // written only when set, so saving works on a project that has no full_tank column yet
      ...(r.fullTank ? { full_tank: true } : {}),
      // murum only, so cement saves never touch the column
      ...(String(r.material||'').trim().toLowerCase()==='murum' ? { material: 'murum' } : {}),
      // written only when set, so saving works before the no_auto_attach column exists on a project
      ...(r.noAutoAttach ? { no_auto_attach: true } : {}),
      // trip picked at confirmation (pump operator or owner); the owner's app attaches to it — see diesel_autoattach.js
      chosen_trip_id: r.chosenTripId||null,
      loan_added_amount: r.loanAddedAmount??null,
      loan_added_by: r.loanAddedBy||null,
      loan_added_at: r.loanAddedAt||null,
    }, { onConflict: 'id', ignoreDuplicates: false });
    if(error && !error.message?.includes('duplicate key')) throw error;
  },
  // Diesel receipt image storage — private bucket, signed URLs only (same pattern as trip-files)
  // `name` (optional) gives the photo a fixed file name so a retry overwrites instead of piling up copies.
  uploadDieselReceipt: async (requestId, file, name) => {
    const ext = (file.name||'').split('.').pop() || 'jpg';
    const path = name ? `${requestId}/${name}` : `${requestId}/${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from('diesel-receipts').upload(path, file, { upsert: true });
    if(error) {
      if (error.message?.includes('Bucket not found')) {
        throw new Error('Storage bucket "diesel-receipts" not found. Create it in Supabase → Storage (private).');
      }
      throw error;
    }
    return path;
  },
  // Used after a "Failed to fetch" to learn what the database really holds (the server may have finished while the reply was lost).
  getDieselRequestRow: async (id) => {
    const { data, error } = await supabase.from('mye_diesel_requests').select('id,status,receipt_no,receipt_image_path').eq('id', id).maybeSingle();
    if(error) throw error;
    return data || null;
  },
  dieselReceiptExists: async (requestId, name) => {
    const { data, error } = await supabase.storage.from('diesel-receipts').list(requestId, { search: name });
    if(error) throw error;
    return (data||[]).some(f => f.name === name);
  },
  getDieselReceiptUrl: async (path, expiresIn = 3600) => {
    const { data, error } = await supabase.storage.from('diesel-receipts').createSignedUrl(path, expiresIn);
    if(error) throw error;
    return data.signedUrl;
  },
  deleteDieselReceipt: async (path) => {
    if(!path) return;
    const { error } = await supabase.storage.from('diesel-receipts').remove([path]);
    if(error) console.warn('Could not delete rejected receipt image:', error.message);
  },
  deleteDieselRequest: async (id) => {
    const { error } = await supabase.from('mye_diesel_requests').delete().eq('id', id);
    if(error) throw error;
  },
  // Same delete, but proves it happened: returns the deleted row and throws if the database
  // deleted nothing (e.g. blocked by permissions), so a failed delete can never look like a success.
  deleteDieselRequestVerified: async (id) => {
    const { data, error } = await supabase.from('mye_diesel_requests').delete().eq('id', id).select('id');
    if(error) throw error;
    if(!data || data.length === 0) throw new Error('Database did not delete the request (nothing matched or not allowed).');
    return data[0];
  },

  getActivity: async () => {
    // Load last 90 days of activity (UI filters further to 7/14/30 days)
    const cutoff = new Date(Date.now() - 90*24*60*60*1000).toISOString();
    const { data, error } = await supabase
      .from('mye_activity').select('*')
      .order('time', { ascending: false }).limit(200)
    if (error) throw error
    return (data||[]).map(activityFromDB)
  },
  logActivity: a => upsertOne('mye_activity', activityToDB, a),

  // Atomic LR number from Supabase sequence (no race conditions)
  // Each attempt is cut off after perAttemptMs and retried: the database call itself
  // takes ~10 ms (max 1 s ever), so a wait of many seconds means the request is stuck
  // on the way — a fresh request normally goes straight through. A real database error
  // (e.g. no sequence for this client/material) is NOT retried.
  // Note: if an attempt reached the database but its reply was lost, that LR number is
  // skipped (a gap in the series) — numbers are never duplicated.
  getNextLR: async (client, material, { attempts = 3, perAttemptMs = 8000 } = {}) => {
    let lastErr
    for (let i = 0; i < attempts; i++) {
      const ctl = new AbortController()
      const timer = setTimeout(() => ctl.abort(), perAttemptMs)
      try {
        const { data, error } = await supabase.rpc('get_next_lr', { p_client: client, p_material: material }).abortSignal(ctl.signal)
        if (error) {
          const aborted = ctl.signal.aborted || /abort/i.test(error.message || '')
          if (!aborted) throw new Error(`LR sequence error: ${error.message}`)
          lastErr = new Error(`no reply within ${perAttemptMs / 1000}s`)
        } else return data // e.g. "SKLC020"
      } catch (e) {
        if (/^LR sequence error/.test(e.message)) throw e
        lastErr = e
      } finally { clearTimeout(timer) }
      console.warn(`[LR] attempt ${i + 1}/${attempts} failed — ${lastErr?.message}`)
    }
    throw new Error(`LR number could not be fetched after ${attempts} tries (${lastErr?.message || 'no reply'}) — check internet connection and try again`)
  },

  // Payment Requests
  getPaymentRequests: async () => {
    try { return await fetchAll('mye_payment_requests', r => ({
      id: r.id, tripId: r.trip_id, lrNo: r.lr_no, truckNo: r.truck_no,
      amount: +(r.amount||0), recipientType: r.recipient_type,
      recipientId: r.recipient_id, recipientName: r.recipient_name,
      accountId: r.account_id, accountName: r.account_name,
      accountNo: r.account_no, ifsc: r.ifsc,
      status: r.status||'pending', notes: r.notes||'',
      createdBy: r.created_by, createdAt: r.created_at,
      paidAt: r.paid_at||'', paidBy: r.paid_by||'',
    })); } catch(e) { console.warn('mye_payment_requests not ready:', e.message); return []; }
  },
  savePaymentRequest: async (pr) => upsertOne('mye_payment_requests', pr => ({
    id: pr.id, trip_id: pr.tripId, lr_no: pr.lrNo, truck_no: pr.truckNo,
    amount: pr.amount, recipient_type: pr.recipientType,
    recipient_id: pr.recipientId, recipient_name: pr.recipientName,
    account_id: pr.accountId, account_name: pr.accountName,
    account_no: pr.accountNo, ifsc: pr.ifsc,
    status: pr.status||'pending', notes: pr.notes||'',
    created_by: pr.createdBy, created_at: pr.createdAt,
    paid_at: pr.paidAt||'', paid_by: pr.paidBy||'',
  }), pr),
  deletePaymentRequest: id => deleteOne('mye_payment_requests', id),

  // Payment advices — frozen copy of each payment batch (one per UTR), for re-sending
  getPaymentAdvices: async () => {
    try { return await fetchAll('mye_payment_advices', r => ({
      id: r.id, utr: r.utr||'', payDate: r.pay_date||'', paidTo: r.paid_to||'', notes: r.notes||'',
      total: +(r.total||0), rows: r.rows||[], empIds: r.emp_ids||[],
      createdBy: r.created_by||'', createdAt: r.created_at||'', ts: +(r.ts||0),
    })); } catch(e) { console.warn('mye_payment_advices not ready:', e.message); return []; }
  },
  savePaymentAdvice: async (a) => upsertOne('mye_payment_advices', a => ({
    id: a.id, utr: a.utr||'', pay_date: a.payDate||'', paid_to: a.paidTo||'', notes: a.notes||'',
    total: a.total||0, rows: a.rows||[], emp_ids: a.empIds||[],
    created_by: a.createdBy||'', created_at: a.createdAt||'', ts: a.ts||Date.now(),
  }), a),

  // Payment advices read from e-mail, waiting for owner review (one row per UTR)
  getAdviceDrafts: async () => {
    try { return await fetchAll('mye_advice_drafts', r => ({
      id: r.id, utr: r.utr||'', payDate: r.pay_date||'', total: +(r.total||0), advice: r.advice||{},
      status: r.status||'waiting', missing: r.missing||[], source: r.source||'email', msgId: r.msg_id||'',
      mailDate: r.mail_date||'', savedAt: r.saved_at||'', createdAt: r.created_at||'', ts: +(r.ts||0),
    })); } catch(e) { console.warn('mye_advice_drafts not ready:', e.message); return []; }
  },
  saveAdviceDraft: async (d) => upsertOne('mye_advice_drafts', d => ({
    id: d.id, utr: d.utr||'', pay_date: d.payDate||'', total: d.total||0, advice: d.advice||{},
    status: d.status||'waiting', missing: d.missing||[], source: d.source||'email', msg_id: d.msgId||'',
    mail_date: d.mailDate||'', saved_at: d.savedAt||'', created_at: d.createdAt||'', ts: d.ts||Date.now(),
  }), d),

  // Daily per-employee Driver Pay balance snapshot (id = "<date>|<empId>").
  getBalanceSnapshots: async () => {
    try { return await fetchAll('mye_balance_snapshots', r => ({
      id: r.id, date: r.snap_date||'', empId: r.emp_id||'', empName: r.emp_name||'',
      trips: +(r.trips||0), total: +(r.total||0), held: +(r.held||0), payable: +(r.payable||0), ts: +(r.ts||0),
    })); } catch(e) { console.warn('mye_balance_snapshots not ready:', e.message); return []; }
  },
  saveBalanceSnapshot: async (x) => upsertOne('mye_balance_snapshots', x => ({
    id: x.id, snap_date: x.date||'', emp_id: x.empId||'', emp_name: x.empName||'',
    trips: x.trips||0, total: x.total||0, held: x.held||0, payable: x.payable||0, ts: x.ts||Date.now(),
  }), x),

  // Action Items — created when invoice scan can't cleanly bill a DI:
  //  type "missing_di"     → DI on the invoice has no matching trip in the app
  //  type "amount_mismatch"→ DI matched, but invoice amount != app's expected amount
  //  type "diesel_no_lr"   → diesel request confirmed/attached but no LR yet;
  //                          uses dieselIndentNo (its own column), NOT diNo —
  //                          di_no is reserved for real Shree DI numbers.
  getActionItems: async () => {
    try { return await fetchAll('mye_action_items', r => ({
      id: r.id, type: r.type, status: r.status||'open',
      diNo: r.di_no||'', grNo: r.gr_no||'', truckNo: r.truck_no||'',
      invoiceNo: r.invoice_no||'', invoiceDate: r.invoice_date||'',
      invoiceAmt: +(r.invoice_amt||0), expectedAmt: +(r.expected_amt||0),
      empId: r.emp_id||'', tripId: r.trip_id||'',
      amount: +(r.amount||0), lrNo: r.lr_no||'',
      dieselIndentNo: r.diesel_indent_no||'',
      note: r.note||'',
      createdAt: r.created_at, resolvedAt: r.resolved_at||'',
    })); } catch(e) { console.warn('mye_action_items not ready:', e.message); return []; }
  },
  saveActionItem: async (ai) => upsertOne('mye_action_items', ai => ({
    id: ai.id, type: ai.type, status: ai.status||'open',
    di_no: ai.diNo||'', gr_no: ai.grNo||'', truck_no: ai.truckNo||'',
    invoice_no: ai.invoiceNo||'', invoice_date: ai.invoiceDate||'',
    invoice_amt: ai.invoiceAmt||0, expected_amt: ai.expectedAmt||0,
    emp_id: ai.empId||'', trip_id: ai.tripId||'',
    amount: ai.amount||0, lr_no: ai.lrNo||'',
    diesel_indent_no: ai.dieselIndentNo||'',
    note: ai.note||'',
    created_at: ai.createdAt, resolved_at: ai.resolvedAt||'',
  }), ai),
  deleteActionItem: id => deleteOne('mye_action_items', id),

  // Generic task-assignment system — owner/manager creates a task, assigns
  // it to an employee, tracks pending/done. type defaults to "manual"
  // (freeform, owner-created); other types (e.g. auto-derived trackers)
  // can be added later without a schema change.
  getTasks: async () => {
    try { return await fetchAll('mye_tasks', r => ({
      id: r.id, title: r.title||'', description: r.description||'',
      type: r.type||'manual', assignedTo: r.assigned_to||'',
      status: r.status||'pending', dueDate: r.due_date||'',
      createdBy: r.created_by||'', createdAt: r.created_at||'',
      completedBy: r.completed_by||'', completedAt: r.completed_at||'',
    })); } catch(e) { console.warn('mye_tasks not ready:', e.message); return []; }
  },
  saveTask: async (t) => upsertOne('mye_tasks', t => ({
    id: t.id, title: t.title||'', description: t.description||'',
    type: t.type||'manual', assigned_to: t.assignedTo||'',
    status: t.status||'pending', due_date: t.dueDate||'',
    created_by: t.createdBy||'', created_at: t.createdAt||'',
    completed_by: t.completedBy||'', completed_at: t.completedAt||'',
  }), t),
  deleteTask: id => deleteOne('mye_tasks', id),

  // Invoice registry — an independent record of invoice existence, separate
  // from trips.diLines (which holds the actual billing detail). Used purely
  // as a cross-check signal: does this diLine's invoiceNo still correspond to
  // an active (non-deleted) registry entry? Soft-delete only (status flips to
  // 'deleted', row is never removed) so the registry itself can't drift out
  // of sync the same way a hard-delete-and-recreate pattern could.
  getInvoiceRegistry: async () => {
    try { return await fetchAll('mye_invoices', r => ({
      id: r.id, invoiceNo: r.invoice_no||r.id, invoiceDate: r.invoice_date||'',
      client: r.client||'', material: r.material||'', totalAmt: +(r.total_amt||0),
      diCount: +(r.di_count||0), status: r.status||'active',
      createdAt: r.created_at||'', createdBy: r.created_by||'',
      deletedAt: r.deleted_at||'', deletedBy: r.deleted_by||'',
    })); } catch(e) { console.warn('mye_invoices not ready:', e.message); return []; }
  },
  saveInvoiceRegistry: async (inv) => upsertOne('mye_invoices', inv => ({
    id: inv.invoiceNo, invoice_no: inv.invoiceNo, invoice_date: inv.invoiceDate||'',
    client: inv.client||'', material: inv.material||'', total_amt: inv.totalAmt||0,
    di_count: inv.diCount||0, status: inv.status||'active',
    created_at: inv.createdAt||'', created_by: inv.createdBy||'',
    deleted_at: inv.deletedAt||'', deleted_by: inv.deletedBy||'',
  }), inv),

  // Clinker bill ledger — aggregate-only, NOT tied to individual trips.
  // "Unbilled tons" = sum(all clinker trips' qty) − sum(active bills' tons).
  getClinkerBills: async () => {
    try { return await fetchAll('mye_clinker_bills', r => ({
      id: r.id, invoiceNo: r.invoice_no||'', invoiceDate: r.invoice_date||'',
      rateLines: r.rate_lines||[], gstPct: +(r.gst_pct||5),
      taxableAmount: +(r.taxable_amount||0), totalAmount: +(r.total_amount||0),
      totalTons: +(r.total_tons||0), status: r.status||'active',
      isPrevFY: !!r.is_prev_fy, prevFYLabel: r.prev_fy_label||'',
      createdAt: r.created_at||'', createdBy: r.created_by||'',
      deletedAt: r.deleted_at||'', deletedBy: r.deleted_by||'',
    })); } catch(e) { console.warn('mye_clinker_bills not ready:', e.message); return []; }
  },
  saveClinkerBill: async (b) => upsertOne('mye_clinker_bills', b => ({
    id: b.id, invoice_no: b.invoiceNo, invoice_date: b.invoiceDate||'',
    rate_lines: b.rateLines||[], gst_pct: b.gstPct||5,
    taxable_amount: b.taxableAmount||0, total_amount: b.totalAmount||0,
    total_tons: b.totalTons||0, status: b.status||'active',
    is_prev_fy: !!b.isPrevFY, prev_fy_label: b.prevFYLabel||'',
    created_at: b.createdAt||'', created_by: b.createdBy||'',
    deleted_at: b.deletedAt||'', deleted_by: b.deletedBy||'',
  }), b),

  // Party contacts lookup
  getPartyContacts: async () => {
    try { return await fetchAll('mye_party_contacts', partyContactFromDB); }
    catch(e) { console.warn('mye_party_contacts not ready:', e.message); return []; }
  },
  savePartyContact: async (c) => {
    const { error } = await supabase.from('mye_party_contacts').upsert({
      id: c.id, party_name: c.partyName, phone: c.phone,
      district: c.district||'', state: c.state||'', pincode: c.pincode||'',
    }, { onConflict: 'id' });
    if (error) throw error;
  },

  // District officers lookup
  getDistrictOfficers: async () => {
    try { return await fetchAll('mye_district_officers', districtOfficerFromDB); }
    catch(e) { console.warn('mye_district_officers not ready:', e.message); return []; }
  },
  saveDistrictOfficer: async (o) => {
    const { error } = await supabase.from('mye_district_officers').upsert({
      id: o.id, district: o.district, state: o.state||'',
      sales_officer_phone: o.salesOfficerPhone||'', sales_officer_email: o.salesOfficerEmail||'',
    }, { onConflict: 'id' });
    if (error) throw error;
  },

  getSettings: async () => {
    const { data } = await supabase.from('mye_settings').select('*').eq('key','app_settings').single()
    return data?.value || { tafalPerTrip: 300 }
  },
  saveSettings: async (val) => {
    const { error } = await supabase.from('mye_settings').upsert({ key: 'app_settings', value: val })
    if (error) throw error
  },

  // ── Phased loader — replaces 15 simultaneous requests with 3 staggered bursts
  // Phase 1 (0ms)   — 4 calls: critical for first render
  // Phase 2 (250ms) — 5 calls: needed within seconds
  // Phase 3 (600ms) — 6 calls: background / secondary data
  loadAll: async (onPhase) => {
    const safe = async (fn, fallback = []) => {
      try { return await fn(); } catch (e) { console.warn('[DB loadAll]', e.message); return fallback; }
    };

    // ── Phase 1: must-have for initial render ─────────────────────────────────
    const [users, settings, trips, vehicles] = await Promise.all([
      safe(() => fetchAll('mye_users', userFromDB)),
      safe(async () => {
        const { data } = await supabase.from('mye_settings').select('*').eq('key','app_settings').single();
        return data?.value || { tafalPerTrip: 300 };
      }, { tafalPerTrip: 300 }),
      safe(async () => {
        // No date cutoff — see getTrips() for why.
        const data = await fetchPaginated(() => supabase.from('mye_trips').select('*').order('date', {ascending:false}).order('id'));
        return (data||[]).map(tripFromDB);
      }),
      safe(async () => { const r = await fetchAll('mye_vehicles', vehicleFromDB); (r||[]).forEach(noteVehicleBase); return r }),
    ]);
    onPhase?.({ users, settings, trips, vehicles });

    await sleep(250);

    // ── Phase 2: needed for billing, payments, employee tabs ──────────────────
    const [employees, payments, pumps, indents, dieselRequests] = await Promise.all([
      safe(() => fetchAll('mye_employees', employeeFromDB)),
      safe(() => fetchRecent('mye_payments', paymentFromDB, 'payment_date')),
      safe(() => fetchAll('mye_pumps', pumpFromDB)),
      safe(() => fetchRecent('mye_indents', indentFromDB, 'date')),
      safe(async () => {
        const { data, error } = await supabase.from('mye_diesel_requests').select('*').order('created_at', {ascending:false});
        if (error) throw error;
        return (data||[]).map(r => ({
          id: r.id, indentNo: r.indent_no, truckNo: r.truck_no, pumpId: r.pump_id,
          amount: +(r.amount||0), dieselAmount: r.diesel_amount!=null ? +(r.diesel_amount) : null,
          cashAmount: r.cash_amount!=null ? +(r.cash_amount) : null,
          requestedBy: r.requested_by||'', date: r.date, pin: r.pin, status: r.status,
          confirmedAmount: r.confirmed_amount!=null ? +(r.confirmed_amount) : null,
          confirmedReason: r.confirmed_reason, confirmedAt: r.confirmed_at,
          fullTank: r.full_tank===true,
          tripId: r.trip_id, lrNo: r.lr_no, createdBy: r.created_by, createdAt: r.created_at,
          ownerVerified: r.owner_verified||false, ownerVerifiedBy: r.owner_verified_by||'', ownerVerifiedAt: r.owner_verified_at||'',
        }));
      }),
    ]);
    onPhase?.({ employees, payments, pumps, indents, dieselRequests });

    await sleep(350);

    // ── Phase 3: background — driver pays, expenses, wallet, activity etc ─────
    const [driverPays, cashTransfers, pumpPayments, settlements, paymentRequests, activity, actionItems, gypsumTrips, gypsumShreeRates, gypsumDriverRates] = await Promise.all([
      safe(() => fetchRecent('mye_driver_payments', driverPayFromDB, 'date')),
      safe(async () => {
        try { return await fetchRecent('mye_cash_transfers', cashTransferFromDB, 'date'); }
        catch(e) { console.warn('mye_cash_transfers not ready:', e.message); return []; }
      }),
      safe(async () => {
        try { return await fetchRecent('mye_pump_payments', pumpPaymentFromDB, 'date'); }
        catch(e) { console.warn('mye_pump_payments not ready:', e.message); return []; }
      }),
      safe(() => fetchRecent('mye_settlements', settlementFromDB, 'date')),
      safe(async () => {
        try { return await fetchAll('mye_payment_requests', r => ({
          id: r.id, tripId: r.trip_id, lrNo: r.lr_no, truckNo: r.truck_no,
          amount: +(r.amount||0), recipientType: r.recipient_type,
          recipientId: r.recipient_id, recipientName: r.recipient_name,
          accountId: r.account_id, accountName: r.account_name,
          accountNo: r.account_no, ifsc: r.ifsc,
          status: r.status||'pending', notes: r.notes||'',
          createdBy: r.created_by, createdAt: r.created_at,
          paidAt: r.paid_at||'', paidBy: r.paid_by||'',
        })); } catch(e) { return []; }
      }),
      safe(async () => {
        const { data, error } = await supabase.from('mye_activity').select('*').order('time', {ascending:false}).limit(200);
        if (error) throw error;
        return (data||[]).map(activityFromDB);
      }),
      safe(async () => {
        try { return await fetchAll('mye_action_items', r => ({
          id: r.id, type: r.type, status: r.status||'open',
          diNo: r.di_no||'', grNo: r.gr_no||'', truckNo: r.truck_no||'',
          invoiceNo: r.invoice_no||'', invoiceDate: r.invoice_date||'',
          invoiceAmt: +(r.invoice_amt||0), expectedAmt: +(r.expected_amt||0),
          empId: r.emp_id||'', tripId: r.trip_id||'',
          note: r.note||'',
          createdAt: r.created_at, resolvedAt: r.resolved_at||'',
        })); } catch(e) { console.warn('mye_action_items not ready:', e.message); return []; }
      }),
      safe(async () => {
        try { return await fetchRecent('mye_gypsum_trips', gypsumTripFromDB, 'date'); }
        catch(e) { console.warn('mye_gypsum_trips not ready:', e.message); return []; }
      }),
      safe(async () => {
        try { return await fetchRecent('mye_gypsum_shree_rates', gypsumShreeRateFromDB, 'effective_from'); }
        catch(e) { console.warn('mye_gypsum_shree_rates not ready:', e.message); return []; }
      }),
      safe(async () => {
        try { return await fetchRecent('mye_gypsum_driver_rates', gypsumDriverRateFromDB, 'effective_from'); }
        catch(e) { console.warn('mye_gypsum_driver_rates not ready:', e.message); return []; }
      }),
    ]);
    onPhase?.({ driverPays, cashTransfers, pumpPayments, settlements, paymentRequests, activity, actionItems, gypsumTrips, gypsumShreeRates, gypsumDriverRates });
  },
}

// ─── HUSK MODULE ─────────────────────────────────────────────────────────────
// Rice / tuvar / soya … husk supply. Twelve mye_husk_* tables (see
// supabase/migrations/2026_10_husk_module.sql). Same conventions as above:
// camelCase in the app, snake_case in the DB, dates as text, ts = epoch ms
// used only to order rows created on the same date.
const nz = v => +(v || 0);
const HUSK = {
  materials: { table: 'mye_husk_materials',
    from: r => ({ id: r.id, name: r.name || '', active: r.active !== false, ts: nz(r.ts), createdBy: r.created_by || '', createdAt: r.created_at || '' }),
    to: o => ({ id: o.id, name: o.name || '', active: o.active !== false, ts: nz(o.ts), created_by: o.createdBy || '', created_at: o.createdAt || '' }) },
  companies: { table: 'mye_husk_companies',
    from: r => ({ id: r.id, name: r.name || '', contact: r.contact || '', active: r.active !== false, ts: nz(r.ts), createdBy: r.created_by || '', createdAt: r.created_at || '' }),
    to: o => ({ id: o.id, name: o.name || '', contact: o.contact || '', active: o.active !== false, ts: nz(o.ts), created_by: o.createdBy || '', created_at: o.createdAt || '' }) },
  customers: { table: 'mye_husk_customers',
    from: r => ({ id: r.id, name: r.name || '', phone: r.phone || '', loanPerTrip: nz(r.loan_per_trip), active: r.active !== false, ts: nz(r.ts), createdBy: r.created_by || '', createdAt: r.created_at || '' }),
    to: o => ({ id: o.id, name: o.name || '', phone: o.phone || '', loan_per_trip: nz(o.loanPerTrip), active: o.active !== false, ts: nz(o.ts), created_by: o.createdBy || '', created_at: o.createdAt || '' }) },
  vehicles: { table: 'mye_husk_vehicles',
    from: r => ({ id: r.id, truckNo: r.truck_no || '', customerId: r.customer_id || '', ts: nz(r.ts), createdBy: r.created_by || '', createdAt: r.created_at || '' }),
    to: o => ({ id: o.id, truck_no: o.truckNo || '', customer_id: o.customerId || '', ts: nz(o.ts), created_by: o.createdBy || '', created_at: o.createdAt || '' }) },
  vehicleOwners: { table: 'mye_husk_vehicle_owners',
    from: r => ({ id: r.id, vehicleId: r.vehicle_id, customerId: r.customer_id, fromDate: r.from_date || '', toDate: r.to_date || '', ts: nz(r.ts), createdBy: r.created_by || '' }),
    to: o => ({ id: o.id, vehicle_id: o.vehicleId, customer_id: o.customerId, from_date: o.fromDate || '', to_date: o.toDate || '', ts: nz(o.ts), created_by: o.createdBy || '' }) },
  companyRates: { table: 'mye_husk_company_rates',
    from: r => ({ id: r.id, companyId: r.company_id, materialId: r.material_id, rate: nz(r.rate), effectiveFrom: r.effective_from || '', ts: nz(r.ts), createdBy: r.created_by || '', createdAt: r.created_at || '' }),
    to: o => ({ id: o.id, company_id: o.companyId, material_id: o.materialId, rate: nz(o.rate), effective_from: o.effectiveFrom || '', ts: nz(o.ts), created_by: o.createdBy || '', created_at: o.createdAt || '' }) },
  customerRates: { table: 'mye_husk_customer_rates',
    from: r => ({ id: r.id, customerId: r.customer_id, materialId: r.material_id, companyId: r.company_id, rate: nz(r.rate), effectiveFrom: r.effective_from || '', ts: nz(r.ts), createdBy: r.created_by || '', createdAt: r.created_at || '' }),
    to: o => ({ id: o.id, customer_id: o.customerId, material_id: o.materialId, company_id: o.companyId, rate: nz(o.rate), effective_from: o.effectiveFrom || '', ts: nz(o.ts), created_by: o.createdBy || '', created_at: o.createdAt || '' }) },
  trips: { table: 'mye_husk_trips',
    from: r => ({
      id: r.id, entryDate: r.entry_date || '', companyId: r.company_id, materialId: r.material_id,
      vehicleId: r.vehicle_id || '', truckNo: r.truck_no || '', customerId: r.customer_id,
      tons: nz(r.tons), companyRate: nz(r.company_rate), customerRate: nz(r.customer_rate),
      companyAmount: nz(r.company_amount), customerAmount: nz(r.customer_amount),
      loanDeduction: nz(r.loan_deduction), customerDeduction: nz(r.customer_deduction),
      dedPaymentId: r.ded_payment_id || '', netPayable: nz(r.net_payable), note: r.note || '',
      enteredBy: r.entered_by || '', enteredAt: r.entered_at || '', editedBy: r.edited_by || '', editedAt: r.edited_at || '', ts: nz(r.ts),
    }),
    to: o => ({
      id: o.id, entry_date: o.entryDate || '', company_id: o.companyId, material_id: o.materialId,
      vehicle_id: o.vehicleId || '', truck_no: o.truckNo || '', customer_id: o.customerId,
      tons: nz(o.tons), company_rate: nz(o.companyRate), customer_rate: nz(o.customerRate),
      company_amount: nz(o.companyAmount), customer_amount: nz(o.customerAmount),
      loan_deduction: nz(o.loanDeduction), customer_deduction: nz(o.customerDeduction),
      ded_payment_id: o.dedPaymentId || '', net_payable: nz(o.netPayable), note: o.note || '',
      entered_by: o.enteredBy || '', entered_at: o.enteredAt || '', edited_by: o.editedBy || '', edited_at: o.editedAt || '', ts: nz(o.ts),
    }) },
  payments: { table: 'mye_husk_payments',
    from: r => ({ id: r.id, kind: r.kind, date: r.date || '', companyId: r.company_id || '', materialId: r.material_id || '', customerId: r.customer_id || '', amount: nz(r.amount), deduction: nz(r.deduction), deductionReason: r.deduction_reason || '', mode: r.mode || '', reference: r.reference || '', note: r.note || '', createdBy: r.created_by || '', createdAt: r.created_at || '', ts: nz(r.ts) }),
    to: o => ({ id: o.id, kind: o.kind, date: o.date || '', company_id: o.companyId || '', material_id: o.materialId || '', customer_id: o.customerId || '', amount: nz(o.amount), deduction: nz(o.deduction), deduction_reason: o.deductionReason || '', mode: o.mode || '', reference: o.reference || '', note: o.note || '', created_by: o.createdBy || '', created_at: o.createdAt || '', ts: nz(o.ts) }) },
  openings: { table: 'mye_husk_openings',
    from: r => ({ id: r.id, partyType: r.party_type, partyId: r.party_id, companyId: r.company_id || '', materialId: r.material_id || '', amount: nz(r.amount), asOf: r.as_of || '', note: r.note || '', createdBy: r.created_by || '', ts: nz(r.ts) }),
    to: o => ({ id: o.id, party_type: o.partyType, party_id: o.partyId, company_id: o.companyId || '', material_id: o.materialId || '', amount: nz(o.amount), as_of: o.asOf || '', note: o.note || '', created_by: o.createdBy || '', ts: nz(o.ts) }) },
  loans: { table: 'mye_husk_loans',
    from: r => ({ id: r.id, customerId: r.customer_id, kind: r.kind, amount: nz(r.amount), date: r.date || '', tripId: r.trip_id || '', reference: r.reference || '', note: r.note || '', createdBy: r.created_by || '', ts: nz(r.ts) }),
    to: o => ({ id: o.id, customer_id: o.customerId, kind: o.kind, amount: nz(o.amount), date: o.date || '', trip_id: o.tripId || '', reference: o.reference || '', note: o.note || '', created_by: o.createdBy || '', ts: nz(o.ts) }) },
  changelog: { table: 'mye_husk_changelog',
    from: r => ({ id: r.id, ts: nz(r.ts), at: r.at || '', by: r.by || '', tableName: r.table_name || '', recordId: r.record_id || '', action: r.action || '', before: r.before || null, after: r.after || null }),
    to: o => ({ id: o.id, ts: nz(o.ts), at: o.at || '', by: o.by || '', table_name: o.tableName || '', record_id: o.recordId || '', action: o.action || '', before: o.before ?? null, after: o.after ?? null }) },
};
export const HUSK_KEYS = Object.keys(HUSK);

// Volume & Turnover report: only the husk trips, for the report tab (not the other eleven husk tables).
export const loadHuskTripsOnly = () => withRetry(() => fetchAll(HUSK.trips.table, HUSK.trips.from));

// Volume report share links (supabase/migrations/2026_12_volume_report.sql). Every failure throws so the screen shows it.
const rpcData = async (fn, args) => { const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data; };
export const ReportShareDB = {
  list: async () => rpcData('mye_report_share_list'),
  create: async (label, by) => rpcData('mye_report_share_create', { p_label: label || null, p_by: by || null }),
  revoke: async (id) => { const ok = await rpcData('mye_report_share_revoke', { p_id: id }); if (ok !== true) throw new Error('That link was not found or is already turned off'); },
};

export const HuskDB = {
  // Loads every Husk table. A table that does not exist yet (SQL not run on this
  // project) comes back as [] and is listed in `missing`, so the screen can say so.
  loadAll: async () => {
    const out = {}; const missing = [];
    await Promise.all(HUSK_KEYS.map(async k => {
      try { out[k] = await fetchAll(HUSK[k].table, HUSK[k].from); }
      catch (e) { out[k] = []; missing.push(HUSK[k].table); console.warn(HUSK[k].table + ' not ready:', e.message); }
    }));
    try { out.dieselRequests = (await fetchPaginated(() => supabase.from('mye_diesel_requests').select('*').eq('material', 'murum').order('id'))).map(murumDieselFromDB); }
    catch (e) { out.dieselRequests = []; missing.push('mye_diesel_requests.material'); console.warn('murum diesel not ready:', e.message); }
    out.missing = missing;
    return out;
  },
  save: (key, rec) => withRetry(() => upsertOne(HUSK[key].table, HUSK[key].to, rec)),
  saveMany: async (key, recs) => {
    if (!recs.length) return;
    const { error } = await supabase.from(HUSK[key].table).upsert(recs.map(HUSK[key].to), { onConflict: 'id' });
    if (error) throw error;
  },
  remove: (key, id) => withRetry(() => deleteOne(HUSK[key].table, id)),
};

// ─── MURUM MODULE ────────────────────────────────────────────────────────────
// Murum (road material) supply. Fifteen mye_murum_* tables (supabase/migrations/2026_12_murum_module.sql). The field maps live in
// murum_tables.js so scripts/murum_tables.test.mjs can check them against the SQL. Every failure throws, so the screen shows it.
export const MurumDB = {
  // A table that does not exist yet (SQL not run on this project) comes back as [] and is listed in `missing`.
  loadAll: async () => {
    const out = {}; const missing = [];
    await Promise.all(MURUM_KEYS.map(async k => {
      try { out[k] = await fetchAll(MURUM[k].table, MURUM[k].from); }
      catch (e) { out[k] = []; missing.push(MURUM[k].table); console.warn(MURUM[k].table + ' not ready:', e.message); }
    }));
    out.missing = missing;
    return out;
  },
  save: (key, rec) => withRetry(() => upsertOne(MURUM[key].table, MURUM[key].to, rec)),
  saveMany: async (key, recs) => {
    if (!recs.length) return;
    const { error } = await supabase.from(MURUM[key].table).upsert(recs.map(MURUM[key].to), { onConflict: 'id' });
    if (error) throw error;
  },
  remove: (key, id) => withRetry(() => deleteOne(MURUM[key].table, id)),
};
