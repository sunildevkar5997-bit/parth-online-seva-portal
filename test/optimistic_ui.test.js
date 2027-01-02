"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadPortalMotionInVm() {
  const code = fs.readFileSync(path.join(__dirname, "..", "public", "portal_motion.js"), "utf8");
  const mockEl = () => ({
    style: { setProperty: () => {} },
    classList: { toggle: () => {}, add: () => {}, remove: () => {} },
    setAttribute: () => {},
    querySelectorAll: () => [],
    addEventListener: () => {}
  });
  const doc = {
    readyState: "complete",
    documentElement: mockEl(),
    body: mockEl(),
    createElement: mockEl,
    querySelectorAll: () => [],
    querySelector: () => null,
    getElementById: () => null,
    addEventListener: () => {}
  };
  const win = {
    location: { origin: "http://127.0.0.1", pathname: "/", search: "" },
    navigator: { onLine: true },
    document: doc,
    addEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  };
  const sandbox = { window: win, self: win, document: doc, navigator: win.navigator, location: win.location, localStorage: win.localStorage, sessionStorage: win.sessionStorage, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, performance, Date, Math, JSON, console };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return win.PortalMotion;
}

test("runOptimistic updates UI immediately and undoes with error message if server refuses", async () => {
  const pm = loadPortalMotionInVm();
  const state = { status: "Pending", docStatus: { aadhaar: "ok" } };
  const errMsgs = [];
  let resolveServer;

  // 1. Server accepts edit
  const pOk = pm.runOptimistic({
    apply: () => {
      const snap = state.status;
      state.status = "Accepted";
      return snap;
    },
    rollback: (snap) => { state.status = snap; },
    commit: () => new Promise((r) => { resolveServer = r; }),
    onError: (m) => errMsgs.push(m)
  });
  // Synchronous instant UI reflection before server responds
  assert.equal(state.status, "Accepted");
  resolveServer({ ok: true });
  const rOk = await pOk;
  assert.equal(rOk.ok, true);
  assert.equal(rOk.reverted, false);
  assert.equal(state.status, "Accepted");
  assert.equal(errMsgs.length, 0);

  // 2. Server refuses edit -> automatic undo + user-facing error message
  const rFail = await pm.runOptimistic({
    apply: () => {
      const snap = state.docStatus.aadhaar;
      state.docStatus.aadhaar = "bad";
      return snap;
    },
    rollback: (snap) => { state.docStatus.aadhaar = snap; },
    commit: async () => ({ ok: false, error: "तुम्हाला ही ऑर्डर बदलण्याची परवानगी नाही" }),
    onError: (m) => errMsgs.push(m)
  });
  assert.equal(rFail.ok, false);
  assert.equal(rFail.reverted, true);
  assert.equal(state.docStatus.aadhaar, "ok", "optimistic change must be rolled back on refusal");
  assert.equal(errMsgs[0], "तुम्हाला ही ऑर्डर बदलण्याची परवानगी नाही");

  // 3. Network rejection -> automatic undo
  const rErr = await pm.runOptimistic({
    apply: () => {
      const snap = state.status;
      state.status = "Done";
      return snap;
    },
    rollback: (snap) => { state.status = snap; },
    commit: async () => { throw new Error("Network down"); },
    onError: (m) => errMsgs.push(m)
  });
  assert.equal(rErr.ok, false);
  assert.equal(rErr.reverted, true);
  assert.equal(state.status, "Accepted");
  assert.equal(errMsgs[1], "Network down");
});

test("admin edits and portal reviews use optimistic UI while payments never do", () => {
  const adminHtml = fs.readFileSync(path.join(__dirname, "..", "public", "admin.html"), "utf8");
  const indexHtml = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");

  assert.match(adminHtml.slice(adminHtml.indexOf("function toggleDocRev"), adminHtml.indexOf("function setPostTrack")), /runOptimistic/);
  assert.match(adminHtml.slice(adminHtml.indexOf("function toggleComboStep"), adminHtml.indexOf("function runArchiveOld")), /runOptimistic/);
  assert.match(adminHtml.slice(adminHtml.indexOf("function setStatus"), adminHtml.indexOf("function markOrderApplied")), /runOptimistic/);
  assert.match(indexHtml.slice(indexHtml.indexOf("function submitPublicFeedback"), indexHtml.indexOf("function applyPortalDesktopUi")), /runOptimistic/);

  // Payments must never be optimistic
  const submitBlock = indexHtml.slice(indexHtml.indexOf("/api/submit-order"), indexHtml.indexOf("/api/submit-order") + 2500);
  const rzpBlock = indexHtml.slice(indexHtml.indexOf("/api/create-razorpay-order"), indexHtml.indexOf("/api/create-razorpay-order") + 2000);
  assert.doesNotMatch(submitBlock, /runOptimistic/);
  assert.doesNotMatch(rzpBlock, /runOptimistic/);
});
