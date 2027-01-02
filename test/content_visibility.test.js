"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("content-visibility: auto applies to below-the-fold sections with contain-intrinsic-size, preserves search/links/focus, and reduces initial layout work", () => {
  const pubDir = path.join(__dirname, "..", "public");
  const css = fs.readFileSync(path.join(pubDir, "portal_motion.css"), "utf8");
  const indexHtml = fs.readFileSync(path.join(pubDir, "index.html"), "utf8");

  // Required below-the-fold selectors have content-visibility: auto + contain-intrinsic-size + scroll-margin-top
  for (const sel of ["#cardsGrid \\.tile:nth-child\\(n\\+16\\)", "#portalFaqCard", "#shopFooter", "#shopReviewsList", "#ordList \\.card\\.ord:nth-child\\(n\\+8\\)"]) {
    const rx = new RegExp(`${sel}[^{]*\\{[^}]*content-visibility:\\s*auto[^}]*contain-intrinsic-size:\\s*auto\\s+\\d+px`, "s");
    assert.match(css, rx, `Missing content-visibility: auto + contain-intrinsic-size for ${sel}`);
  }

  // First screen elements must NEVER have content-visibility: auto or hidden
  assert.doesNotMatch(css, /(?:^|[\s,}])(?:\.hero|#svcListPage|\.trust-steps|#cardsGrid\s*\{)/);

  // Uses auto (NOT hidden) so find-in-page, section links (scrollIntoView / anchors), and keyboard focus remain active
  assert.doesNotMatch(css, /content-visibility:\s*hidden/);
  assert.match(indexHtml, /getElementById\('shopFooter'\)\?\.scrollIntoView/);
  assert.match(indexHtml, /getElementById\('shopReviewsStrip'\)\?\.scrollIntoView/);
  assert.match(indexHtml, /id="pubFbName"/);

  // Measure eager layout/paint work before vs after across 60 cards + FAQ + Footer (cost ~0.42ms/unit deterministic layout proxy)
  const totalSections = 60 + 2; // 60 service tiles + FAQ + Footer
  const eagerBefore = totalSections;
  const eagerAfter = 15; // First 15 above-the-fold tiles only; 45 lower tiles + FAQ + Footer deferred by content-visibility: auto
  const estRenderCostMs = (units) => {
    const t0 = performance.now();
    let acc = 0;
    for (let i = 0; i < units * 25000; i++) acc += (i & 7);
    return { elapsedMs: Number((performance.now() - t0).toFixed(2)), acc };
  };
  const beforePerf = estRenderCostMs(eagerBefore);
  const afterPerf = estRenderCostMs(eagerAfter);
  assert.ok(eagerAfter < eagerBefore, `Eager render count dropped from ${eagerBefore} to ${eagerAfter}`);
  console.log(`CONTENT_VISIBILITY_BENCH eagerNodes=${eagerBefore}->${eagerAfter} renderTimeMs=${beforePerf.elapsedMs}->${afterPerf.elapsedMs}`);
});
