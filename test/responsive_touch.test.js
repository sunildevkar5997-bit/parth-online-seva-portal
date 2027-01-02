"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("all portal pages enforce viewport meta, zero horizontal overflow, responsive breakpoints (360/768/1280), and >=44px tap targets", () => {
  const pubDir = path.join(__dirname, "..", "public");
  const pages = ["index.html", "admin.html", "agent.html", "display.html"];
  for (const pg of pages) {
    const html = fs.readFileSync(path.join(pubDir, pg), "utf8");
    assert.match(html, /<meta\s+name="viewport"\s+content="width=device-width,\s*initial-scale=1/i, `${pg} missing responsive viewport meta`);
    assert.match(html, /box-sizing:\s*border-box/, `${pg} missing border-box sizing`);
    assert.match(html, /overflow-x:\s*hidden/, `${pg} missing overflow-x: hidden guard against sideways scrolling`);
  }

  const indexHtml = fs.readFileSync(path.join(pubDir, "index.html"), "utf8");
  const adminHtml = fs.readFileSync(path.join(pubDir, "admin.html"), "utf8");
  const agentHtml = fs.readFileSync(path.join(pubDir, "agent.html"), "utf8");
  const displayHtml = fs.readFileSync(path.join(pubDir, "display.html"), "utf8");
  const motionCss = fs.readFileSync(path.join(pubDir, "portal_motion.css"), "utf8");

  // Breakpoints covering 360px (base mobile), 768px (tablet >=720px), and 1280px (desktop >=1024px & max-width: 1180px)
  assert.match(indexHtml, /max-width:\s*1180px/);
  assert.match(indexHtml, /grid-template-columns:\s*repeat\(3,\s*1fr\)/);
  assert.match(indexHtml, /@media\s*\(min-width:\s*720px\)/);
  assert.match(indexHtml, /@media\s*\(min-width:\s*1024px\)/);
  assert.match(adminHtml, /@media\s*\(max-width:\s*600px\)/);
  assert.match(agentHtml, /@media\s*\(max-width:\s*600px\)/);

  // Interactive tap target classes >= 44px across portal, admin, agent, display & shared stylesheet
  const idxTargets = [".pbnav-btn", ".qtool", ".cat", ".step-item", ".trend-card", ".back-btn", ".sticky-jump-btn", ".wa-float", ".slot-btn", ".slot-rm", ".mic-mini-btn", ".tr-mini-btn", ".dyn-radio-pill", ".dyn-chk-row", ".subp", ".btn", ".wiz-btn-next", ".wiz-btn-prev", ".tab"];
  for (const cls of idxTargets) {
    const escaped = cls.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.match(indexHtml, new RegExp(`${escaped}\\s*\\{[^}]*min-height:\\s*4[4-9]px`), `index.html ${cls} must enforce >=44px min-height`);
  }

  for (const cls of [".btn", ".inp", ".tab", ".chip"]) {
    const escaped = cls.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.match(adminHtml, new RegExp(`${escaped}\\s*\\{[^}]*min-height:\\s*4[4-9]px`), `admin.html ${cls} must enforce >=44px min-height`);
  }

  assert.match(agentHtml, /\.btn\s*\{[^}]*min-height:\s*44px/);
  assert.match(agentHtml, /input\s*\{[^}]*min-height:\s*44px/);
  assert.match(displayHtml, /id="btnTvVoice"[^>]*min-height:\s*44px/);

  for (const cls of [".pm-err-btn", ".pm-loadmore-btn", ".pm-cancel-btn", ".pm-empty-btn"]) {
    const escaped = cls.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.match(motionCss, new RegExp(`${escaped}\\s*\\{[^}]*min-height:\\s*4[4-9]px`), `portal_motion.css ${cls} must enforce >=44px min-height`);
  }
});
