// What is still owed on a trip, ignoring the party pouch (this is the figure By Employee adds up).
// Moved here from Driver Pay so the same number can be used when a negative trip is covered from the
// employee's other trips. gross - (advance + tafal + diesel + shortage + shortage/loan recovery) - paid so far, never below 0.
export const tripBalancePlain = (t, paidSoFar = 0) => {
  const gross = (t.diLines && t.diLines.length > 1)
    ? t.diLines.reduce((s, d) => s + (d.qty || 0) * (d.givenRate || 0), 0)
    : (t.qty || 0) * (t.givenRate || 0);
  const deducts = (t.advance || 0) + (t.tafal || 0) + (t.dieselEstimate || 0) + ((t.shortage || 0) * (t.givenRate || 0))
    + (t.shortageRecovery || 0) + (t.loanRecovery || 0);
  return Math.max(0, Math.max(0, gross - deducts) - (+paidSoFar || 0));
};
