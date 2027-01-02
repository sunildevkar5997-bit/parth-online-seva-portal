#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");

const ROOT_DIR = path.resolve(__dirname, "..");

const SKIP_DIRS = new Set([".git", "node_modules", "data", "uploads", "orders"]);
const SKIP_REL_PREFIXES = ["public/pdfjs/", "public/jsQR.min.js", "public/mh_villages.json.gz"];
const TEXT_EXTS = new Set([".js", ".mjs", ".cjs", ".json", ".html", ".css", ".yml", ".yaml", ".md", ".txt", ".sh", ".env", ""]);

const SECRET_RULES = [
  { name: "Razorpay Live Key", re: /\brzp_live_[0-9A-Za-z]{8,}\b/g },
  { name: "Google/Firebase API Key", re: /\bAIza[0-9A-Za-z_-]{20,}\b/g },
  { name: "GitHub Token", re: /\b(?:ghp_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,})\b/g },
  { name: "Slack Token", re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g },
  { name: "AWS Access Key", re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: "Private Key Block", re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/g },
  { name: "Telegram Bot Token Literal", re: /\b\d{8,11}:AA[0-9A-Za-z_-]{25,}\b/g },
  {
    name: "Hardcoded Service Secret Env Assignment",
    re: /\b(?:RAZORPAY_KEY_SECRET|UPSTASH_REDIS_REST_TOKEN|FIREBASE_DB_SECRET|WA_TOKEN|RENDER_API_KEY|AUTH_SECRET)\s*[:=]\s*["'](?!\$\{\{|mock_|test_)[A-Za-z0-9_.\-:=+/]{16,}["']/g
  }
];

function shouldSkipRel(relPath) {
  const clean = String(relPath || "").replace(/\\/g, "/").replace(/^\/+/, "");
  if (!clean) return true;
  if (SKIP_REL_PREFIXES.some((p) => clean === p || clean.startsWith(p))) return true;
  const parts = clean.split("/");
  if (parts.some((p) => SKIP_DIRS.has(p))) return true;
  const ext = path.extname(clean).toLowerCase();
  const base = path.basename(clean);
  if (base === "Dockerfile" || base === ".env.example" || base === "pre-commit") return false;
  return !TEXT_EXTS.has(ext);
}

function scanText(text, label = "input") {
  const findings = [];
  const lines = String(text || "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.includes("secret-scan:ignore")) continue;
    for (const rule of SECRET_RULES) {
      rule.re.lastIndex = 0;
      let m;
      while ((m = rule.re.exec(line)) !== null) {
        const snippet = m[0];
        if (label.startsWith("test/") && /dummy|fake|sample|fixture/i.test(snippet + line)) continue;
        findings.push({
          file: label,
          line: i + 1,
          rule: rule.name,
          preview: snippet.slice(0, 8) + "..."
        });
      }
    }
  }
  return findings;
}

function walkFiles(dir, rootDir = dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    const rel = path.relative(rootDir, abs).replace(/\\/g, "/");
    if (ent.isDirectory()) {
      if (!SKIP_DIRS.has(ent.name) && !SKIP_REL_PREFIXES.some((p) => (rel + "/").startsWith(p))) {
        walkFiles(abs, rootDir, out);
      }
    } else if (ent.isFile() && !shouldSkipRel(rel)) {
      out.push({ abs, rel });
    }
  }
  return out;
}

function scanWorkingTree(rootDir = ROOT_DIR) {
  const files = walkFiles(rootDir, rootDir);
  const findings = [];
  for (const f of files) {
    if (f.rel.startsWith("test/")) continue;
    const txt = fs.readFileSync(f.abs, "utf8");
    findings.push(...scanText(txt, f.rel));
  }
  return { scannedFiles: files.filter((f) => !f.rel.startsWith("test/")).length, findings };
}

function scanStagedFiles(rootDir = ROOT_DIR) {
  const raw = execSync("git diff --cached --name-only --diff-filter=ACM", { cwd: rootDir, encoding: "utf8" }).trim();
  if (!raw) return { scannedFiles: 0, findings: [] };
  const rels = raw.split(/\r?\n/).filter((r) => !shouldSkipRel(r));
  const findings = [];
  for (const rel of rels) {
    const txt = execSync(`git show ":${rel}"`, { cwd: rootDir, encoding: "utf8" });
    findings.push(...scanText(txt, rel));
  }
  return { scannedFiles: rels.length, findings };
}

function scanGitHistory(rootDir = ROOT_DIR) {
  const preFilterRe = "rzp_live_|AIza[0-9A-Za-z_-]{20,}|ghp_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}|xox[baprs]-[0-9A-Za-z-]{10,}|AKIA[0-9A-Z]{16}|PRIVATE KEY|[0-9]{8,11}:AA[0-9A-Za-z_-]{25,}|(RAZORPAY_KEY_SECRET|UPSTASH_REDIS_REST_TOKEN|FIREBASE_DB_SECRET|WA_TOKEN|RENDER_API_KEY|AUTH_SECRET)";
  const out = execSync(
    `git log --all -U0 --no-ext-diff -G"${preFilterRe}" -- . ":(exclude)public/pdfjs" ":(exclude)public/jsQR.min.js" ":(exclude)public/mh_villages.json.gz" ":(exclude)test"`,
    { cwd: rootDir, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }
  );
  const findings = [];
  let curFile = "git-history";
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith("+++ b/")) {
      curFile = line.slice(6).trim();
      continue;
    }
    if (!line.startsWith("+") || line.startsWith("+++")) continue;
    const content = line.slice(1);
    if (content.includes("secret-scan:ignore")) continue;
    for (const rule of SECRET_RULES) {
      rule.re.lastIndex = 0;
      const m = rule.re.exec(content);
      if (m) {
        findings.push({ file: curFile, line: 0, rule: rule.name, preview: m[0].slice(0, 8) + "..." });
      }
    }
  }
  return { findings };
}

if (require.main === module) {
  const args = new Set(process.argv.slice(2));
  const res = args.has("--staged")
    ? scanStagedFiles()
    : args.has("--history")
      ? scanGitHistory()
      : scanWorkingTree();
  if (args.has("--all")) {
    const hist = scanGitHistory();
    res.findings.push(...hist.findings);
  }
  if (res.findings.length) {
    console.error("SECRET_SCAN_FAILED", JSON.stringify(res.findings, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify({ ok: true, mode: args.has("--staged") ? "staged" : (args.has("--history") ? "history" : "working_tree"), scannedFiles: res.scannedFiles || 0, findings: 0 }));
}

module.exports = { SECRET_RULES, scanText, scanWorkingTree, scanStagedFiles, scanGitHistory, shouldSkipRel };
