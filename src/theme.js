// Colours and the rupee formatter of the main app, shared so the fast /diesel page looks the same.
export const C = {
  bg:"#f0f6fc", card:"#ffffff", card2:"#e8f0fa", border:"#ccddf0",
  accent:"#1565c0", green:"#1b6e3a", red:"#b91c1c", blue:"#1565c0",
  purple:"#6d28d9", teal:"#0e7490", orange:"#c67c00",
  text:"#0a1f3a", muted:"#4a7090", dim:"#dce8f4",
};
export const fmt = n => "₹"+Number(n||0).toLocaleString("en-IN",{maximumFractionDigits:2});
