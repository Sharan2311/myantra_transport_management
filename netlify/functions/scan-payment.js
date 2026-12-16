// netlify/functions/scan-payment.js

const PAYMENT_PROMPT = `You are extracting data from an HDFC Bank payment confirmation screenshot.
The payment type can be: NEFT, Within HDFC Bank, RTGS, IMPS, or UPI.

CRITICAL: This is used for financial records. Copy every value exactly as shown.
If a field is not visible or unclear, return null — never guess.

FIND THESE FIELDS IN THE SCREENSHOT:

1. The large rupee amount at the top (e.g. ₹41,900)
2. Text below the amount — often contains LR numbers (e.g. SKLC209)
3. The date shown near "Request Accepted" (e.g. Apr 18, 2026)
4. Label "Paid To:" → copy the name exactly
5. Label "HDFC Transaction ID:" → copy the alphanumeric value exactly
6. Label "Reference Number:" → copy the value exactly (may be short like HDFCH... or long numeric)
7. Label with "A/c:" (Savings/Current/A/c) → copy the account number
8. Label "Paid By:" → copy the name exactly

Return ONLY this JSON:
{
  "amount": <number without commas or ₹, or null>,
  "paidTo": "<exact text after Paid To: or null>",
  "referenceNo": "<exact Reference Number value or null>",
  "transactionId": "<exact HDFC Transaction ID value or null>",
  "paymentDate": "<YYYY-MM-DD format or null>",
  "recipientAccount": "<account number or null>",
  "paidBy": "<exact text after Paid By: or null>",
  "lrNumbers": ["LR numbers found, e.g. SKLC209"],
  "narration": null
}`;

// Second, independent read of ONLY the reference number, spelled out character by character. The two reads must
// agree exactly; if they do not, the scan is refused ("fill manually") rather than trusting a possibly wrong digit.
const REF_PROMPT = `This is an HDFC Bank payment confirmation screenshot.
Find the line labelled "Reference Number" (NOT "HDFC Transaction ID"). Read it slowly, one character at a time, and
count the characters. Do not skip, merge or add any character. If it is not clearly visible return null.
Return ONLY this JSON: {"referenceNo": "<value or null>", "characters": ["H","D","F","C","H", ...], "count": <number>}`;

const normRef = (x) => String(x == null ? "" : x).replace(/\s+/g, "").toUpperCase();

// -> { ok:true, referenceNo } | { ok:false, why }
const reconcileReference = (full, refRead) => {
  const a = normRef(full && full.referenceNo);
  if (!a) return { ok: false, why: "referenceNo not read" };
  if (!refRead) return { ok: false, why: "second read of the reference failed" };
  const b = normRef(refRead.referenceNo);
  if (!b) return { ok: false, why: "second read of the reference found nothing" };
  if (a !== b) return { ok: false, why: `two reads disagree (${a} vs ${b})` };
  if (Array.isArray(refRead.characters) && refRead.characters.length) {
    const spelled = normRef(refRead.characters.join(""));
    if (spelled !== a) return { ok: false, why: `spelled-out reference differs (${spelled} vs ${a})` };
  }
  if (refRead.count != null && Number(refRead.count) !== a.length) return { ok: false, why: `character count ${refRead.count} does not match ${a.length}` };
  return { ok: true, referenceNo: String(full.referenceNo).trim() };
};

const CHEAP_MODEL = "claude-haiku-4-5-20251001";
const STRONG_MODEL = "claude-sonnet-5-5"; // only asked when the two cheap reads disagree

// Tie-break: the strong read of the reference must pass its own checks AND equal one of the two cheap reads.
// -> { ok:true, referenceNo } | { ok:false, why }
const arbitrateReference = (full, cheapRef, strongRef, strongWhy) => {
  if (!strongRef) return { ok: false, why: "the tie-break read failed" + (strongWhy ? " — " + strongWhy : "") };
  const self = reconcileReference({ referenceNo: strongRef.referenceNo }, strongRef);
  if (!self.ok) return { ok: false, why: "tie-break read unclear: " + self.why };
  const s = normRef(strongRef.referenceNo);
  if (s === normRef(full && full.referenceNo) || s === normRef(cheapRef && cheapRef.referenceNo)) return { ok: true, referenceNo: String(strongRef.referenceNo).trim() };
  return { ok: false, why: "three reads disagree" };
};

const askModel = async (apiKey, model, base64, mediaType, text) => {
  let response, data;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise(r => setTimeout(r, attempt * 2000));
    response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model, max_tokens: 1024,
        messages: [{ role: "user", content: [
          { type: "image", source: { type: "base64", media_type: mediaType || "image/jpeg", data: base64 } },
          { type: "text", text }
        ] }]
      }),
    });
    data = await response.json();
    if (response.status !== 529) break;
    console.log(`[scan-payment] Overloaded (529), attempt ${attempt + 1}/3, retrying...`);
  }
  return { response, data };
};

// First complete JSON object in the model's text. The models sometimes add a sentence before or after the JSON, which
// made a strict JSON.parse fail and the whole scan "fail". String-aware, so braces inside values do not confuse it.
const extractJsonObject = (text) => {
  const t = String(text || "").replace(/```json|```/g, "");
  for (let i = t.indexOf("{"); i >= 0 && i < t.length; i = t.indexOf("{", i + 1)) {
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < t.length; j++) {
      const c = t[j];
      if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) { try { return JSON.parse(t.slice(i, j + 1)); } catch (e) { break; } }
    }
  }
  return null;
};
const parseJson = (data) => extractJsonObject((data && data.content || []).find(b => b.type === "text")?.text || "");

// Why a model call gave nothing usable — shown in the error so a failure can be understood, not guessed at.
const callWhy = (call) => {
  if (!call || !call.response) return "no response";
  if (!call.response.ok || (call.data && call.data.error)) return `API ${call.response.status}${call.data && call.data.error ? ": " + (call.data.error.message || call.data.error.type || "error") : ""}`;
  return "reply had no readable JSON";
};

const costOf = (data, model) => {
  if (!data || !data.usage) return 0;
  const haiku = /haiku/.test(model);
  const costUSD = (data.usage.input_tokens * (haiku ? 0.80 : 3.00) + data.usage.output_tokens * (haiku ? 4.00 : 15.00)) / 1_000_000;
  return +(costUSD * 84).toFixed(4);
};

exports.reconcileReference = reconcileReference;
exports.arbitrateReference = arbitrateReference;
exports.extractJsonObject = extractJsonObject;

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  try {
    const body_parsed = JSON.parse(event.body);
    const { base64, mediaType } = body_parsed;
    const apiKey = body_parsed.anthropicKey || process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return { statusCode: 500, body: JSON.stringify({ error: "ANTHROPIC_API_KEY not set" }) };
    }
    if (!base64) {
      return { statusCode: 400, body: JSON.stringify({ error: "No image data provided" }) };
    }

    const [full, refCall] = await Promise.all([
      askModel(apiKey, CHEAP_MODEL, base64, mediaType, PAYMENT_PROMPT),
      askModel(apiKey, CHEAP_MODEL, base64, mediaType, REF_PROMPT),
    ]);
    let _costInr = costOf(full.data, CHEAP_MODEL) + costOf(refCall.data, CHEAP_MODEL);
    let usedModel = CHEAP_MODEL;

    if (full.response.status === 529) {
      return { statusCode: 503, body: JSON.stringify({ error: "Anthropic API is busy. Please try again in a moment." }) };
    }
    if (!full.response.ok || full.data.error) {
      const errMsg = full.data.error?.message || JSON.stringify(full.data.error) || `API ${full.response.status}`;
      console.error("scan-payment API error:", errMsg);
      return { statusCode: 200, body: JSON.stringify({ error: "Anthropic API error: " + errMsg }) };
    }

    const parsed = parseJson(full.data);
    if (!parsed) {
      return { statusCode: 200, body: JSON.stringify({ error: "Could not parse AI response." }) };
    }

    // Strict validation — all critical fields must be extracted
    const missing = [];
    if (parsed.amount == null || parsed.amount <= 0) missing.push("amount");
    if (!parsed.paidTo || !String(parsed.paidTo).trim()) missing.push("paidTo");
    if (!parsed.referenceNo || !String(parsed.referenceNo).trim()) missing.push("referenceNo");
    if (!parsed.paymentDate || !String(parsed.paymentDate).trim()) missing.push("paymentDate");
    if (missing.length > 0) {
      return { statusCode: 200, body: JSON.stringify({ error: "Could not read: " + missing.join(", ") + ". Please fill manually." }) };
    }

    // The reference number is what duplicate detection depends on: it must be read the same way twice.
    // Only when the two cheap reads disagree is the stronger model asked, once, to break the tie.
    const refRead = refCall && refCall.response.ok ? parseJson(refCall.data) : null;
    let rec = reconcileReference(parsed, refRead);
    if (!rec.ok) {
      console.log("[scan-payment] cheap reads disagree (" + rec.why + ") — asking " + STRONG_MODEL);
      const strong = await askModel(apiKey, STRONG_MODEL, base64, mediaType, REF_PROMPT);
      _costInr += costOf(strong.data, STRONG_MODEL);
      usedModel = STRONG_MODEL;
      const strongRead = strong.response.ok ? parseJson(strong.data) : null;
      rec = arbitrateReference(parsed, refRead, strongRead, strongRead ? "" : callWhy(strong));
    }
    if (!rec.ok) {
      console.error("[scan-payment] reference not trusted:", rec.why);
      return { statusCode: 200, body: JSON.stringify({ error: "Could not read the reference number reliably (" + rec.why + "). Please type it in manually." }) };
    }
    parsed.referenceNo = rec.referenceNo;

    // Clean up — trim strings
    if (parsed.paidTo)          parsed.paidTo          = String(parsed.paidTo).trim();
    if (parsed.transactionId)   parsed.transactionId   = String(parsed.transactionId).trim();
    if (parsed.paidBy)          parsed.paidBy          = String(parsed.paidBy).trim();

    // Normalise LR numbers
    parsed.lrNumbers = Array.isArray(parsed.lrNumbers)
      ? parsed.lrNumbers.map(lr => String(lr).trim().toUpperCase()).filter(lr => lr.length > 0)
      : [];

    parsed._costInr = +_costInr.toFixed(4);
    parsed._scanType = "payment_scan";
    parsed._model = usedModel;
    return { statusCode: 200, headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed) };

  } catch (error) {
    console.error("scan-payment error:", error);
    return { statusCode: 200, body: JSON.stringify({ error: "Function error: " + error.message }) };
  }
};
