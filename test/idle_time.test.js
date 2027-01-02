"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadPmInVm(withRic = true) {
  const code = fs.readFileSync(path.join(__dirname, "..", "public", "portal_motion.js"), "utf8");
  const ricCalls = [];
  const win = {
    location: { origin: "http://127.0.0.1", pathname: "/", search: "" },
    navigator: { onLine: true },
    addEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    ...(withRic ? {
      requestIdleCallback: (cb, opts) => {
        ricCalls.push(opts);
        return setTimeout(() => {
          let calls = 0;
          cb({ didTimeout: false, timeRemaining: () => (calls++ < 2 ? 18 : 2) });
        }, 5);
      }
    } : {})
  };
  const doc = {
    readyState: "complete",
    documentElement: { style: { setProperty: () => {} }, classList: { toggle: () => {} } },
    body: { classList: { toggle: () => {} } },
    createElement: () => ({ style: {}, classList: { add: () => {}, remove: () => {} }, setAttribute: () => {}, querySelectorAll: () => [] }),
    querySelectorAll: () => [],
    querySelector: () => null,
    getElementById: () => null,
    addEventListener: () => {}
  };
  win.document = doc;
  const sandbox = { window: win, self: win, document: doc, navigator: win.navigator, location: win.location, localStorage: win.localStorage, sessionStorage: win.sessionStorage, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, performance, Date, Math, JSON, console };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return { pm: win.PortalMotion, ricCalls };
}

test("runIdleQueue uses requestIdleCallback with timeout, supports setTimeout fallback, and keeps slices under 50ms", async () => {
  // 1. Native requestIdleCallback + timeout + multi-slice yielding
  const { pm, ricCalls } = loadPmInVm(true);
  const doneOrder = [];
  const sliceTimes = [];
  const tasks = Array.from({ length: 6 }, (_, i) => () => {
    const t0 = performance.now();
    let x = 0;
    for (let k = 0; k < 10000; k++) x += k;
    doneOrder.push(i + (x & 0));
    sliceTimes.push(performance.now() - t0);
  });
  const res = await pm.runIdleQueue(tasks, { timeout: 1500, minSliceMs: 6, maxBatchMs: 32 }).promise;
  assert.equal(res.done, 6);
  assert.deepEqual(doneOrder, [0, 1, 2, 3, 4, 5]);
  assert.ok(ricCalls.length >= 2, "must split queued tasks across multiple idle callbacks");
  assert.equal(ricCalls[0].timeout, 1500);
  assert.ok(Math.max(...sliceTimes) < 50, "every idle slice must stay under 50ms");

  // 2. Fallback when requestIdleCallback is unavailable
  const { pm: pmFallback, ricCalls: fbCalls } = loadPmInVm(false);
  assert.equal(fbCalls.length, 0);
  let fbCount = 0;
  await pmFallback.runIdleQueue([() => fbCount++, () => fbCount++], { timeout: 500 }).promise;
  assert.equal(fbCount, 2);

  // 3. Portal, addons, and admin wire non-critical preload/FAQ/below-the-fold batches to idle queue
  const pubDir = path.join(__dirname, "..", "public");
  const indexHtml = fs.readFileSync(path.join(pubDir, "index.html"), "utf8");
  const addonsJs = fs.readFileSync(path.join(pubDir, "portal_addons.js"), "utf8");
  const adminHtml = fs.readFileSync(path.join(pubDir, "admin.html"), "utf8");

  assert.match(indexHtml, /runIdleQueue\(prewarmTasks,\s*\{\s*timeout:\s*1500/);
  assert.match(indexHtml, /scheduleIdle\(\(\)\s*=>\s*checkCustomerLoyalty/);
  assert.match(addonsJs, /runIdleQueue\(\[\(\)\s*=>\s*renderFaq\(\)\]/);
  assert.match(adminHtml, /runIdleQueue\(tasks,\s*\{\s*timeout:\s*900,\s*maxBatchMs:\s*28/);
});
