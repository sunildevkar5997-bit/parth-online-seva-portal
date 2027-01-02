"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadPortalMotionInVm(fetchImpl) {
  const code = fs.readFileSync(path.join(__dirname, "..", "public", "portal_motion.js"), "utf8");
  const mockEl = () => ({
    style: { setProperty: () => {} },
    classList: { toggle: () => {}, add: () => {}, remove: () => {} },
    setAttribute: () => {},
    getAttribute: () => "",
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
    innerWidth: 1024,
    innerHeight: 768,
    addEventListener: () => {},
    removeEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    requestAnimationFrame: (fn) => setTimeout(() => fn(Date.now()), 16),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  };
  const sandbox = {
    window: win,
    self: win,
    document: doc,
    navigator: win.navigator,
    location: win.location,
    localStorage: win.localStorage,
    sessionStorage: win.sessionStorage,
    fetch: fetchImpl || (async () => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ ok: true }) })),
    Headers,
    AbortController,
    DOMException,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    performance,
    Date,
    Math,
    JSON,
    console
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return win.PortalMotion;
}

test("search debounce waits 300ms after last key and cancels superseded requests", async () => {
  const seenSignals = [];
  const pm = loadPortalMotionInVm((_url, opts) => {
    seenSignals.push(opts.signal);
    return new Promise((resolve, reject) => {
      opts.signal?.addEventListener("abort", () => {
        reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
      });
      setTimeout(() => resolve({ ok: true, status: 200, headers: new Headers(), json: async () => ({ ok: true }) }), 150);
    });
  });

  assert.equal(pm.SEARCH_DEBOUNCE_MS, 300);

  const calls = [];
  const signals = [];
  const debouncer = pm.createDebouncedSearch(async (q, ctx) => {
    calls.push(q);
    signals.push(ctx.signal);
    await new Promise((r) => setTimeout(r, 120));
  }, { delayMs: 300 });

  debouncer.trigger("p");
  await new Promise((r) => setTimeout(r, 80));
  debouncer.trigger("pa");
  await new Promise((r) => setTimeout(r, 80));
  debouncer.trigger("pan");

  // Not yet 300ms after last key -> zero calls executed
  await new Promise((r) => setTimeout(r, 180));
  assert.equal(calls.length, 0, "rapid keystrokes within 300ms should not fire early");

  // Wait past 300ms so "pan" runs and starts its 120ms async work
  await new Promise((r) => setTimeout(r, 160));
  assert.deepEqual(calls, ["pan"]);
  assert.equal(signals[0].aborted, false);

  // Typing a new query cancels the still-running "pan" request via AbortController
  debouncer.trigger("pan card");
  assert.equal(signals[0].aborted, true, "older in-flight search request must be aborted");

  await new Promise((r) => setTimeout(r, 340));
  assert.deepEqual(calls, ["pan", "pan card"]);

  // Verify shared network coordinator cancels older trackSearch fetch when superseded
  const p1 = pm.network.fetch("/api/track?q=111", { cancelKey: "trackSearch", retries: 0 }).catch((e) => e);
  const p2 = pm.network.fetch("/api/track?q=222", { cancelKey: "trackSearch", retries: 0 });
  const r1 = await p1;
  const r2 = await p2;
  assert.equal(seenSignals.length, 2);
  assert.equal(seenSignals[0].aborted, true, "network coordinator must abort earlier cancelKey request");
  assert.equal(r1.name, "AbortError");
  assert.equal(r2.ok, true);
});

test("portal & admin search inputs use 300ms debounced handlers and cancelKey", () => {
  const indexHtml = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  const adminHtml = fs.readFileSync(path.join(__dirname, "..", "public", "admin.html"), "utf8");

  const svcFnBlock = indexHtml.slice(indexHtml.indexOf("function onSvcSearch"), indexHtml.indexOf("function scrollToOrderForm"));
  const trkFnBlock = indexHtml.slice(indexHtml.indexOf("function onTrackSearchInput"), indexHtml.indexOf("async function runTrackSearch"));
  const admFnBlock = adminHtml.slice(adminHtml.indexOf("function onAdminSearchInput"), adminHtml.indexOf("function renderOrders"));

  assert.match(indexHtml, /id="svcSearchIn"[^>]*oninput="onSvcSearch\(this\.value\)"/);
  assert.match(svcFnBlock, /createDebouncedSearch\([\s\S]*delayMs:\s*300/);
  assert.match(indexHtml, /id="trackQIn"[^>]*oninput="onTrackSearchInput\(this\.value\)"/);
  assert.match(trkFnBlock, /createDebouncedSearch\([\s\S]*delayMs:\s*300/);
  assert.match(indexHtml, /\/api\/track\?q=[\s\S]*cancelKey:\s*"trackSearch"[\s\S]*signal:\s*opts\.signal/);

  assert.match(adminHtml, /id="qSearch"[^>]*oninput="onAdminSearchInput\(\)"/);
  assert.match(admFnBlock, /createDebouncedSearch\([\s\S]*delayMs:\s*300/);
});
