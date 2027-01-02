"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const zlib = require("node:zlib");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "parth-br-test-"));
process.env.DATA_DIR = tmpDir;
process.env.SHOP_PIN = "4321";

const { server } = require("../server");

function reqRaw(baseUrl, pathname, acceptEncoding) {
  return new Promise((resolve, reject) => {
    const headers = acceptEncoding ? { "Accept-Encoding": acceptEncoding } : {};
    http.get(`${baseUrl}${pathname}`, { headers }, (res) => {
      const ch = [];
      res.on("data", (d) => ch.push(d));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(ch) }));
    }).on("error", reject);
  });
}

describe("Brotli compression with gzip fallback", () => {
  let baseUrl = "";

  before(async () => {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("serves Brotli (br) for HTML & JSON when client accepts br,gzip, and falls back to gzip otherwise", async () => {
    const brHtml = await reqRaw(baseUrl, "/", "br, gzip, deflate");
    assert.equal(brHtml.status, 200);
    assert.equal(brHtml.headers["content-encoding"], "br");
    assert.ok(String(brHtml.headers.vary || "").toLowerCase().includes("accept-encoding"));
    const decodedHtml = zlib.brotliDecompressSync(brHtml.buf).toString("utf8");
    assert.ok(decodedHtml.includes("<!doctype html>") || decodedHtml.includes("<html"));

    const brJson = await reqRaw(baseUrl, "/api/config", "br, gzip");
    assert.equal(brJson.status, 200);
    assert.equal(brJson.headers["content-encoding"], "br");
    const cfg = JSON.parse(zlib.brotliDecompressSync(brJson.buf).toString("utf8"));
    assert.equal(cfg.ok, true);
    assert.ok(Array.isArray(cfg.cards));

    const gzJson = await reqRaw(baseUrl, "/api/config", "gzip");
    assert.equal(gzJson.status, 200);
    assert.equal(gzJson.headers["content-encoding"], "gzip");
    const cfgGz = JSON.parse(zlib.gunzipSync(gzJson.buf).toString("utf8"));
    assert.equal(cfgGz.ok, true);
  });
});
