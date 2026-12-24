import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const sandbox = mkdtempSync(join(tmpdir(), "connector-action-rehearsal-package-"));

try {
  // npm lifecycle scripts may write arbitrary text to stdout. Keep pack's
  // machine-readable JSON separate from that output instead of parsing a
  // combined stream.
  const result = spawnSync("npm", ["pack", "--json", "--pack-destination", sandbox], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.error, undefined, `npm pack could not be executed: ${result.error?.message}`);
  const [pack] = JSON.parse(result.stdout);
  const files = new Set(pack.files.map((file) => file.path));

  const required = [
    "dist/src/cli.js",
    "dist/src/planner.js",
    "fixtures/meeting-followup.json",
    "fixtures/crm-note.json",
    "SKILL.md",
    "README.md",
    "docs/PRD.md",
    "docs/TASKS.md",
    "LICENSE",
    "SECURITY.md",
    "CHANGELOG.md"
  ];

  const missing = required.filter((file) => !files.has(file));
  assert.deepEqual(missing, [], `Package is missing files:\n${missing.join("\n")}`);

  const tarball = join(sandbox, pack.filename);
  const installPrefix = join(sandbox, "installed");
  execFileSync("npm", ["install", "--prefix", installPrefix, "--ignore-scripts", tarball], {
    encoding: "utf8",
    stdio: "pipe"
  });

  const bin = join(installPrefix, "node_modules", ".bin", "connector-action-rehearsal");
  const packageRoot = join(installPrefix, "node_modules", "connector-action-rehearsal");
  const fixture = join(packageRoot, "fixtures", "meeting-followup.json");
  const crmFixture = join(packageRoot, "fixtures", "crm-note.json");
  assert.doesNotThrow(() => readFileSync(bin), "Installed package did not expose its CLI bin");

  const plan = spawnSync(bin, ["plan", fixture, "--format", "markdown", "--fail-on", "forbidden"], {
    encoding: "utf8"
  });
  assert.equal(plan.status, 0, plan.stderr);
  assert.match(plan.stdout, /# Connector Action Rehearsal/);
  assert.match(plan.stdout, /Risk: draft\\-only/);
  assert.equal(plan.stderr, "");
  assert.equal(plan.error, undefined, `Installed CLI could not be executed: ${plan.error?.message}`);

  const crmPlan = spawnSync(bin, ["plan", crmFixture, "--format", "json", "--fail-on", "forbidden"], {
    encoding: "utf8"
  });
  assert.equal(crmPlan.status, 0, crmPlan.stderr);
  assert.equal(crmPlan.stderr, "");
  assert.equal(crmPlan.error, undefined, `Installed CLI could not be executed: ${crmPlan.error?.message}`);
  const crmDecision = JSON.parse(crmPlan.stdout).decision;
  assert.equal(crmDecision, "approval-required", `Expected decision approval-required, received ${crmDecision}`);

  const help = spawnSync(bin, [], { encoding: "utf8" });
  assert.equal(help.status, 2);
  assert.equal(help.stdout, "");
  assert.match(help.stderr, /Usage: connector-action-rehearsal plan/);
  assert.equal(help.error, undefined, `Installed CLI help could not be executed: ${help.error?.message}`);

  console.log(
    `package smoke ok: installed ${pack.filename}, verified meeting and crm plans, and help exit ${help.status}`
  );
} finally {
  rmSync(sandbox, { recursive: true, force: true });
}
