import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const cli = resolve(repoRoot, "dist/src/cli.js");

test("malformed CLI options exit nonzero with an actionable diagnostic", () => {
  const result = spawnSync(process.execPath, [cli, "plan", "fixtures/meeting-followup.json", "--format", "xml"], {
    cwd: repoRoot,
    encoding: "utf8"
  });

  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /Error: Invalid value for --format: xml/);
  assert.match(result.stderr, /Usage: connector-action-rehearsal plan/);
  assert.equal(result.stdout, "");
});
