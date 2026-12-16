// Pump-slip scan: turn the AI's text answer into rows. The AI is told "JSON array only" but sometimes adds text
// around it (or answers "[]" and then explains). Take the first complete JSON array; never show a raw JSON.parse error.
const NO_ROWS = "No truck rows found in this image. Upload a pump slip or the pump's Excel screenshot (truck, indent, HSD, advance), or a bank payment receipt.";
const noRows = () => Object.assign(new Error(NO_ROWS), { noRows: true });   // the caller may then try the image as a bank receipt

function firstJsonValue(text) {
  const start = text.search(/[\[{]/);
  if (start < 0) return null;
  const open = text[start], close = open === "[" ? "]" : "}";
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

export function parsePumpSlipEntries(text) {
  const clean = String(text || "").replace(/```json|```/g, "").trim();
  const chunk = firstJsonValue(clean);
  if (!chunk) throw noRows();
  let v;
  try { v = JSON.parse(chunk); } catch { throw new Error("The scan answer could not be read. Please try the upload again."); }
  const rows = Array.isArray(v) ? v : [v];
  if (rows.length === 0) throw noRows();
  return rows;
}
