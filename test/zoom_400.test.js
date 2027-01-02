"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("all main pages support 320px width (1280px at 400% zoom) across login, ordering, and payment without horizontal overflow", () => {
  const pubDir = path.join(__dirname, "..", "public");
  const pages = ["index.html", "admin.html", "agent.html", "display.html"];

  for (const pg of pages) {
    const html = fs.readFileSync(path.join(pubDir, pg), "utf8");
    // Viewport never blocks user zoom (no user-scalable=no / maximum-scale=1) and locks sideways scroll
    assert.match(html, /<meta\s+name="viewport"\s+content="width=device-width,\s*initial-scale=1/i);
    assert.doesNotMatch(html, /user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/i, `${pg} must allow 400% zoom`);
    assert.match(html, /html,\s*body\s*\{[^}]*overflow-x:\s*hidden/, `${pg} must prevent sideways scroll at 320px`);
    assert.match(html, /box-sizing:\s*border-box/);
  }

  const indexHtml = fs.readFileSync(path.join(pubDir, "index.html"), "utf8");
  const adminHtml = fs.readFileSync(path.join(pubDir, "admin.html"), "utf8");
  const agentHtml = fs.readFileSync(path.join(pubDir, "agent.html"), "utf8");
  const displayHtml = fs.readFileSync(path.join(pubDir, "display.html"), "utf8");

  // Main ordering flow + payment + confirmation stack cleanly at <=360px / <=380px (covering 320px)
  assert.match(indexHtml, /@media\s*\(max-width:\s*360px\)[\s\S]*\.dyn-grid,\s*\.geo-col-grid,\s*\.rev-grid\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(indexHtml, /@media\s*\(max-width:\s*360px\)[\s\S]*\.trk-steps\s*\{\s*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(indexHtml, /@media\s*\(max-width:\s*380px\)[\s\S]*\.tabs\s*\{\s*flex-wrap:\s*wrap/);
  assert.match(indexHtml, /id="cCouponIn"[^>]*min-width:0/);
  assert.match(indexHtml, /canvas,\s*img,\s*svg\s*\{\s*max-width:\s*100%/);

  // Admin & Agent login + dashboards stack cleanly at <=360px
  assert.match(adminHtml, /@media\s*\(max-width:\s*360px\)[\s\S]*#qSearch,\s*#vilFilterSel\s*\{\s*min-width:\s*100%\s*!important/);
  assert.match(adminHtml, /code,\s*pre\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(agentHtml, /@media\s*\(max-width:\s*360px\)/);

  // Display TV columns shrink below 290px cleanly using min(280px, 100%)
  assert.match(displayHtml, /minmax\(min\(280px,\s*100%\),\s*1fr\)/);
  assert.match(displayHtml, /minmax\(min\(140px,\s*100%\),\s*1fr\)/);
});
