"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const { execSync, spawnSync } = require("node:child_process");

const { scanText, scanWorkingTree, scanGitHistory } = require("../scripts/secret_scan");

test("secret scan verifies clean repo and git history and blocks committing secrets via pre-commit hook", () => {
  // 1. Live repo working tree + built public/ files + full git history are clean
  const wt = scanWorkingTree(path.resolve(__dirname, ".."));
  assert.ok(wt.scannedFiles >= 10);
  assert.deepEqual(wt.findings, [], `Unexpected working tree secrets: ${JSON.stringify(wt.findings)}`);

  const hist = scanGitHistory(path.resolve(__dirname, ".."));
  assert.deepEqual(hist.findings, [], `Unexpected git history secrets: ${JSON.stringify(hist.findings)}`);

  // 2. Pattern detector catches high-risk leaks while ignoring normal code
  const rzpFake = "rzp_" + "live_" + "AbCdEf12345678";
  const aizaFake = "AIza" + "SyFakeTestKey1234567890abcd";
  const privFake = "-----BEGIN " + "PRIVATE KEY-----";
  assert.equal(scanText(`const k = "${rzpFake}";`, "public/app.js").length, 1);
  assert.equal(scanText(`GOOGLE_KEY=${aizaFake}`, "config.js").length, 1);
  assert.equal(scanText(privFake, "key.pem").length, 1);
  assert.equal(scanText(`placeholder="rzp_live_... किंवा rzp_test_..."`, "public/admin.html").length, 0);

  // 3. Pre-commit hook rejects a staged file containing a leaked secret and allows clean commits
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "setu-secret-hook-"));
  try {
    execSync("git init", { cwd: tmpRepo, stdio: "ignore" });
    execSync('git config user.name "Test"', { cwd: tmpRepo, stdio: "ignore" });
    execSync('git config user.email "test@example.com"', { cwd: tmpRepo, stdio: "ignore" });
    fs.mkdirSync(path.join(tmpRepo, "scripts"), { recursive: true });
    fs.mkdirSync(path.join(tmpRepo, ".githooks"), { recursive: true });
    fs.copyFileSync(path.resolve(__dirname, "../scripts/secret_scan.js"), path.join(tmpRepo, "scripts/secret_scan.js"));
    fs.copyFileSync(path.resolve(__dirname, "../.githooks/pre-commit"), path.join(tmpRepo, ".githooks/pre-commit"));
    fs.chmodSync(path.join(tmpRepo, ".githooks/pre-commit"), 0o755);
    execSync("git config core.hooksPath .githooks", { cwd: tmpRepo, stdio: "ignore" });

    fs.writeFileSync(path.join(tmpRepo, "leak.js"), `const secret = "${rzpFake}";\n`);
    execSync("git add leak.js", { cwd: tmpRepo, stdio: "ignore" });
    const failCommit = spawnSync("git", ["commit", "-m", "should fail"], { cwd: tmpRepo, encoding: "utf8" });
    assert.notEqual(failCommit.status, 0, "pre-commit hook must block staged secret");
    assert.match(failCommit.stderr + failCommit.stdout, /SECRET_SCAN_FAILED/);

    fs.writeFileSync(path.join(tmpRepo, "leak.js"), 'const secret = process.env.RAZORPAY_KEY_ID || "";\n');
    execSync("git add leak.js", { cwd: tmpRepo, stdio: "ignore" });
    const okCommit = spawnSync("git", ["commit", "-m", "clean"], { cwd: tmpRepo, encoding: "utf8" });
    assert.equal(okCommit.status, 0, "clean commit must succeed");
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});
