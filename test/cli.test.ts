import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const cli = resolve(repoRoot, "dist/src/cli.js");

function runCli(...args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], { cwd: repoRoot, encoding: "utf8" });
}

test("--help prints usage and exits successfully", () => {
  const result = runCli("--help");

  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /Usage: connector-action-rehearsal plan/);
  assert.equal(result.stdout, "");
});

test("--version prints package version and exits successfully", () => {
  const result = runCli("--version");

  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /Usage: connector-action-rehearsal plan/);
  assert.equal(result.stdout, "");
});

test("malformed CLI options exit nonzero with an actionable diagnostic", () => {
  const result = runCli("plan", "fixtures/meeting-followup.json", "--format", "xml");

  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /Error: Invalid value for --format: xml/);
  assert.match(result.stderr, /Usage: connector-action-rehearsal plan/);
  assert.equal(result.stdout, "");
});
