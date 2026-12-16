// What the pump is owed for one diesel request. Diesel part = confirmed amount, else the requested diesel; cash is added on top.
// With neither figure, `amount` is all there is (it already includes cash). Moved out of the Diesel screen so the fast page can show the same figure.
export const pumpOwedAmount = r => {
  const dieselPart = r.confirmedAmount != null ? r.confirmedAmount : (r.dieselAmount != null ? r.dieselAmount : null);
  if (dieselPart != null) return dieselPart + (r.cashAmount||0);
  return r.amount || 0;
};
