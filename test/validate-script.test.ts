import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const script = join(repoRoot, "scripts/validate.sh");
const expected = [
  "npm:run check",
  "npm:test",
  "npm:run smoke",
  "node:dist/src/cli.js plan fixtures/crm-note.json --format json --fail-on forbidden",
  "npm:run package:smoke"
];

async function setup(failure?: { command: string; status: number }, parent = tmpdir()) {
  const dir = await mkdtemp(join(parent, "validate-script-"));
  const log = join(dir, "calls");
  await mkdir(join(dir, "bin"));
  const shim = (name: string) => {
    const fail = failure && name === "npm"
      ? `[ "$*" != '${failure.command}' ] || exit ${failure.status}\n`
      : "";
    return `#!/bin/sh\nprintf '%s:%s\\n' '${name}' "$*" >> ${JSON.stringify(log)}\n${fail}`;
  };
  await writeFile(join(dir, "bin", "npm"), shim("npm"), { mode: 0o755 });
  await writeFile(join(dir, "bin", "node"), shim("node"), { mode: 0o755 });
  return { dir, log };
}

async function run(failure?: { command: string; status: number }, parent = tmpdir()) {
  const { dir, log } = await setup(failure, parent);
  const result = spawnSync("bash", [script], { cwd: dir, encoding: "utf8", env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}` } });
  return { result, calls: (await readFile(log, "utf8")).trim().split("\n") };
}

test("validate.sh runs the real ordered commands with exact arguments", async () => {
  const { result, calls } = await run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(calls, expected);
});

test("validate.sh logs ordered commands when the temp path contains shell-special characters", async () => {
  const parent = await mkdtemp(join(tmpdir(), "validate '"));
  const { result, calls } = await run(undefined, parent);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(calls, expected);
});

test("validate.sh stops at the first failing validation command", async () => {
  const { result, calls } = await run({ command: "test", status: 17 });
  assert.equal(result.status, 17);
  assert.deepEqual(calls, ["npm:run check", "npm:test"]);
});

test("validate.sh preserves a later failure status and skips remaining commands", async () => {
  const { result, calls } = await run({ command: "run smoke", status: 23 });
  assert.equal(result.status, 23);
  assert.deepEqual(calls, ["npm:run check", "npm:test", "npm:run smoke"]);
});

test("validate.sh reports a missing npm executable deterministically", async () => {
  const dir = await mkdtemp(join(tmpdir(), "validate-no-npm-"));
  const bin = join(dir, "bin");
  await mkdir(bin);
  const node = join(bin, "node");
  await writeFile(node, "#!/bin/sh\\nexit 0\\n", { mode: 0o755 });
  const result = spawnSync("/bin/bash", [script], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, PATH: bin }
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /npm: command not found|npm: No such file or directory/);
});

test("smoke removes its temporary plan after success and assertion failure", async () => {
  const dir = await mkdtemp(join(tmpdir(), "smoke-cleanup-"));
  const plan = join(dir, ".smoke-plan.json");
  const pkg = JSON.parse(await readFile(join(repoRoot, "package.json"), "utf8"));
  assert.ok(pkg.scripts.smoke.includes("; status=$?; rm -f .smoke-plan.json; exit $status"));

  const run = (assertionStatus: number) => spawnSync("bash", ["-c", `node -e 'process.stdout.write("{}")' > .smoke-plan.json && node -e 'process.exit(${assertionStatus})'; status=$?; rm -f .smoke-plan.json; exit $status`], { cwd: dir, encoding: "utf8" });
  const success = run(0);
  assert.equal(success.status, 0, success.stderr);
  assert.deepEqual(await readdir(dir), []);

  const failure = run(19);
  assert.equal(failure.status, 19);
  assert.deepEqual(await readdir(dir), []);
});
