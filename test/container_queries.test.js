"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("reusable cards use container queries for 250px, 400px, and 800px container widths while page layouts stay media-query driven", () => {
  const pubDir = path.join(__dirname, "..", "public");
  const css = fs.readFileSync(path.join(pubDir, "portal_motion.css"), "utf8");
  const indexHtml = fs.readFileSync(path.join(pubDir, "index.html"), "utf8");

  // Cards declare inline-size container contexts
  assert.match(css, /body\s+#cardsGrid\s+\.tile[\s\S]*container-type:\s*inline-size/);
  assert.match(css, /body\s+\.slot-box[\s\S]*container-type:\s*inline-size/);
  assert.match(css, /body\s+\.card\.ord[\s\S]*container-type:\s*inline-size/);

  // Explicit @container breakpoints cover narrow (~250px), medium (~400px), and wide (~800px) cards
  assert.match(css, /@container\s+portal-tile\s*\(max-width:\s*260px\)/);
  assert.match(css, /@container\s+portal-tile\s*\(min-width:\s*360px\)/);
  assert.match(css, /@container\s+portal-tile\s*\(min-width:\s*680px\)/);
  assert.match(css, /@container\s+slot-card\s*\(max-width:\s*320px\)/);
  assert.match(css, /@container\s+slot-card\s*\(min-width:\s*640px\)/);
  assert.match(css, /@container\s+order-card\s*\(max-width:\s*300px\)/);
  assert.match(css, /@container\s+order-card\s*\(min-width:\s*380px\)/);
  assert.match(css, /@container\s+order-card\s*\(min-width:\s*720px\)/);

  // Page layout grids stay on @media viewport queries rather than @container
  const mq720 = indexHtml.slice(indexHtml.indexOf("@media (min-width: 720px)"), indexHtml.indexOf("@media (min-width: 1024px)"));
  const mq1024 = indexHtml.slice(indexHtml.indexOf("@media (min-width: 1024px)"), indexHtml.indexOf("html.desktop-force"));
  assert.match(mq720, /\.grid\s*\{\s*grid-template-columns:\s*repeat\(4,\s*1fr\)/);
  assert.match(mq1024, /\.grid\s*\{\s*grid-template-columns:\s*repeat\(6,\s*1fr\)/);
});
