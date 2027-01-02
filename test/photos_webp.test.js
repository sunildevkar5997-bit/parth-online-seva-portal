"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");

test("serves WebP at display size while preserving original PNG", async (t) => {
  const pubDir = path.join(__dirname, "..", "public");
  const origPng = fs.readFileSync(path.join(pubDir, "og-banner.png"));
  const fullWebp = fs.readFileSync(path.join(pubDir, "og-banner.webp"));
  const smallWebp = fs.readFileSync(path.join(pubDir, "og-banner-640.webp"));

  assert.ok(origPng.length > fullWebp.length, "WebP must be smaller than original PNG");
  assert.ok(fullWebp.length > smallWebp.length, "640w WebP must be smaller than 1200w WebP");
  assert.equal(fullWebp.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(smallWebp.subarray(0, 4).toString("ascii"), "RIFF");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setu-photos-"));
  process.env.DATA_DIR = tmpDir;
  process.env.SHOP_PIN = "1234";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  const { server } = require("../server");
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // Browser supporting WebP gets WebP for display, and smaller 640w variant when requested
  const rWebp = await fetch(`${baseUrl}/og-banner.png`, { headers: { Accept: "image/webp,image/png,*/*" } });
  assert.equal(rWebp.status, 200);
  assert.equal(rWebp.headers.get("content-type"), "image/webp");
  assert.match(String(rWebp.headers.get("vary") || ""), /Accept/i);
  assert.deepEqual(Buffer.from(await rWebp.arrayBuffer()), fullWebp);

  const r640 = await fetch(`${baseUrl}/og-banner.png?w=640`, { headers: { Accept: "image/webp,*/*" } });
  assert.equal(r640.status, 200);
  assert.equal(r640.headers.get("content-type"), "image/webp");
  assert.deepEqual(Buffer.from(await r640.arrayBuffer()), smallWebp);

  // Original preserved via ?original=1 or non-WebP crawler Accept
  const rOrig = await fetch(`${baseUrl}/og-banner.png?original=1`, { headers: { Accept: "image/webp,*/*" } });
  assert.equal(rOrig.status, 200);
  assert.equal(rOrig.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await rOrig.arrayBuffer()), origPng);
});

test("PortalMotion.makeWebpThumb scales down to thumbnail size as WebP without altering original upload", async () => {
  const code = fs.readFileSync(path.join(__dirname, "..", "public", "portal_motion.js"), "utf8");
  const indexHtml = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  const recordedCanvas = [];

  class MockImage {
    constructor() { this.onload = null; this.onerror = null; }
    set src(v) {
      this._src = v;
      this.naturalWidth = 1200;
      this.naturalHeight = 900;
      this.width = 1200;
      this.height = 900;
      setTimeout(() => this.onload && this.onload(), 5);
    }
  }

  const doc = {
    readyState: "complete",
    documentElement: { style: { setProperty: () => {} }, classList: { toggle: () => {} } },
    body: { classList: { toggle: () => {} } },
    createElement: (tag) => {
      if (tag === "canvas") {
        const cv = {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage: () => {} }),
          toDataURL: (mime, q) => {
            recordedCanvas.push({ w: cv.width, h: cv.height, mime, q });
            return "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
          }
        };
        return cv;
      }
      return { style: {}, classList: { add: () => {}, remove: () => {} }, setAttribute: () => {}, querySelectorAll: () => [] };
    },
    querySelectorAll: () => [],
    querySelector: () => null,
    getElementById: () => null,
    addEventListener: () => {}
  };

  const win = {
    location: { origin: "http://127.0.0.1", pathname: "/", search: "" },
    navigator: { onLine: true },
    document: doc,
    Image: MockImage,
    addEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  };

  const sandbox = { window: win, self: win, document: doc, Image: MockImage, navigator: win.navigator, location: win.location, localStorage: win.localStorage, sessionStorage: win.sessionStorage, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, performance, Date, Math, JSON, console };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);

  const origDataUrl = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/";
  const thumb = await win.PortalMotion.makeWebpThumb(origDataUrl, { maxWidth: 160, maxHeight: 120 });
  assert.ok(thumb.startsWith("data:image/webp;base64,"));
  assert.deepEqual(recordedCanvas[0], { w: 160, h: 120, mime: "image/webp", q: 0.82 });
  assert.match(indexHtml, /f\.thumbUrl \|\| f\.dataUrl/);
});
