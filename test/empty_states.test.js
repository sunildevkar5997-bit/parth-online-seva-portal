"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("all portal, admin, and agent empty states explain what belongs there and include a single 44px CTA button", () => {
  const pubDir = path.join(__dirname, "..", "public");
  const css = fs.readFileSync(path.join(pubDir, "portal_motion.css"), "utf8");
  const indexHtml = fs.readFileSync(path.join(pubDir, "index.html"), "utf8");
  const adminHtml = fs.readFileSync(path.join(pubDir, "admin.html"), "utf8");
  const agentHtml = fs.readFileSync(path.join(pubDir, "agent.html"), "utf8");

  assert.match(css, /\.pm-empty-state\b/);
  assert.match(css, /\.pm-empty-btn[\s\S]*min-height:\s*44px/);

  // Count structured empty states across each HTML app and verify every one has a title, desc, and single .pm-empty-btn
  const checkHtml = (name, html, expectedMin) => {
    const matches = html.match(/class="(?:card )?pm-empty-state"[\s\S]*?<button[^>]*class="pm-empty-btn"[\s\S]*?<\/button>\s*<\/div>/g) || [];
    assert.ok(matches.length >= expectedMin, `${name} should define >= ${expectedMin} structured empty states, found ${matches.length}`);
    for (const block of matches) {
      assert.match(block, /class="pm-empty-title"[^>]*>[^<]+/);
      assert.match(block, /class="pm-empty-desc"[^>]*>[^<]+/);
      assert.match(block, /येथे|दिसतात|दिसते|दिसेल/);
      const btnCount = (block.match(/class="pm-empty-btn"/g) || []).length;
      assert.equal(btnCount, 1, `${name} empty state must have exactly one fill CTA button`);
    }
  };

  checkHtml("index.html", indexHtml, 3);  // services empty, track empty, reviews empty
  checkHtml("admin.html", adminHtml, 5);  // report agents, leads, settings agents, filtered orders, no orders
  checkHtml("agent.html", agentHtml, 2);  // agent orders empty, payouts empty
});
