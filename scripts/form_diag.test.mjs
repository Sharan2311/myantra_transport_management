import assert from "node:assert/strict";
import { deviceInfo, startDiag, diagLine } from "../src/form_diag.js";
const tests = []; const test = (n, f) => tests.push([n, f]);
const ANDROID = { userAgent: "Mozilla/5.0 (Linux; Android 13; SM-A135F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.144 Mobile Safari/537.36", onLine: true, connection: { effectiveType: "3g", rtt: 450, downlink: 0.7, saveData: false } };
const IPHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1", onLine: true };
test("android phone is described with os, browser and network", () => {
  const d = deviceInfo(ANDROID);
  assert.match(d, /Android 13/); assert.match(d, /Chrome 120/); assert.match(d, /3g/); assert.match(d, /rtt 450ms/);
});
test("iphone is described and missing network info does not break it", () => {
  const d = deviceInfo(IPHONE); assert.match(d, /iOS 17/); assert.match(d, /Safari/);
});
test("offline is shown", () => assert.match(deviceInfo({ ...ANDROID, onLine: false }), /OFFLINE/));
test("no navigator at all gives a harmless text", () => assert.equal(typeof deviceInfo(undefined), "string"));
test("diagLine has form, outcome, milliseconds, reason and device", () => {
  const l = diagLine({ form: "Diesel request", outcome: "BLOCKED", ms: 1234.6, reason: "No pump selected", device: "Android 13" });
  assert.equal(l, "Diesel request · BLOCKED · 1235 ms · No pump selected · Android 13");
});
test("diagLine leaves out empty parts", () => assert.equal(diagLine({ form: "F", outcome: "OK", ms: 5, device: "" }), "F · OK · 5 ms"));
test("startDiag logs OK with time taken and extra info", async () => {
  const seen = []; let t = 1000; const d = startDiag("Diesel request", (a, b) => seen.push([a, b]), ANDROID, () => t);
  t = 1850; d.done("form ready 420 ms");
  assert.equal(seen.length, 1); assert.equal(seen[0][0], "FORM DIAG"); assert.match(seen[0][1], /Diesel request · OK · 850 ms · form ready 420 ms · Android 13/);
});
test("startDiag logs BLOCKED and FAILED with the reason", () => {
  const seen = []; const d = startDiag("Pay request", (a, b) => seen.push(b), ANDROID, () => 0);
  d.blocked("Enter amount."); d.failed("Failed to fetch");
  assert.match(seen[0], /Pay request · BLOCKED · 0 ms · Enter amount\./); assert.match(seen[1], /Pay request · FAILED · 0 ms · Failed to fetch/);
});
test("a log function that throws or rejects never breaks the form", async () => {
  const d1 = startDiag("F", () => { throw new Error("x"); }, ANDROID); d1.done();
  const d2 = startDiag("F", () => Promise.reject(new Error("y")), ANDROID); d2.failed("e");
  await new Promise(r => setTimeout(r, 10));
});
test("a missing log function is fine", () => { const d = startDiag("F", null, ANDROID); d.done(); d.blocked("x"); d.failed("y"); });
test("long reasons are cut so the log stays small", () => {
  const seen = []; startDiag("F", (a, b) => seen.push(b), ANDROID, () => 0).failed("x".repeat(1000));
  assert.ok(seen[0].length < 450);
});
let ok = 0;
for (const [n, f] of tests) { try { await f(); console.log("ok -", n); ok++; } catch (e) { console.log("not ok -", n, e.message); process.exit(1); } }
console.log(ok + " tests passed");
