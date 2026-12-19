import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createPlan } from "../src/planner.js";
import { parseFixture } from "../src/schema.js";
import { formatMarkdown } from "../src/format.js";

function runCli(...args: string[]) {
  return spawnSync(process.execPath, ["dist/src/cli.js", ...args], { encoding: "utf8" });
}

const minimalFixture = {
  id: "fixture-001",
  connector: "example-connector",
  action: "contact_lookup",
  actor: "agent",
  target: "ExampleCo",
  reason: "Verify the nested fixture shape.",
  payload: { query: "ExampleCo" }
};

test("rejects unsupported runtime action values before planning", () => {
  const invalidFixture = { ...minimalFixture, action: "unknown" };

  assert.throws(() => parseFixture(invalidFixture), /Unsupported action: unknown/);
});

test("accepts omitted optional fixture metadata", () => {
  const fixture = parseFixture(minimalFixture);
  assert.deepEqual(fixture.evidence, []);
  assert.equal(fixture.rollback, undefined);
  assert.equal(fixture.approval, undefined);
});

test("preserves valid nested fixture metadata", () => {
  const fixture = parseFixture({
    ...minimalFixture,
    evidence: [" notes/example.md "],
    rollback: " Remove the draft. ",
    approval: { required: false, approver: " reviewer " }
  });

  assert.deepEqual(fixture.evidence, ["notes/example.md"]);
  assert.equal(fixture.rollback, " Remove the draft. ");
  assert.deepEqual(fixture.approval, { required: false, approver: " reviewer " });
});

test("trims surrounding whitespace from evidence entries", () => {
  const fixture = parseFixture({ ...minimalFixture, evidence: [" notes/example.md "] });
  assert.deepEqual(fixture.evidence, ["notes/example.md"]);
});

test("rejects malformed evidence metadata", () => {
  for (const evidence of [null, "notes/example.md", 42, {}, [null], [42], [{}], [""], ["   "]]) {
    assert.throws(
      () => parseFixture({ ...minimalFixture, evidence }),
      /Fixture field evidence(?:\[\d+\])? must be (?:an array of non-empty strings|a non-empty string)\./
    );
  }
});

test("rejects malformed rollback metadata", () => {
  for (const rollback of [null, false, 42, {}, [], ["undo"], "", "   "]) {
    assert.throws(
      () => parseFixture({ ...minimalFixture, rollback }),
      /Fixture field rollback must be a non-empty string\./
    );
  }
});

test("rejects malformed approval metadata", () => {
  for (const approval of [null, false, 42, "required", []]) {
    assert.throws(
      () => parseFixture({ ...minimalFixture, approval }),
      /Fixture field approval must be an object\./
    );
  }

  for (const required of [undefined, null, 0, 1, "false", {}, []]) {
    assert.throws(
      () => parseFixture({ ...minimalFixture, approval: { required } }),
      /Fixture field approval\.required must be a boolean\./
    );
  }

  for (const approver of [null, false, 42, {}, [], "", "   "]) {
    assert.throws(
      () => parseFixture({ ...minimalFixture, approval: { required: true, approver } }),
      /Fixture field approval\.approver must be a non-empty string\./
    );
  }
});

test("creates approval-ready plan for CRM note", async () => {
  const fixture = parseFixture(JSON.parse(await readFile(resolve("fixtures/crm-note.json"), "utf8")));
  const plan = createPlan(fixture);
  assert.equal(plan.risk, "write-after-approval");
  assert.equal(plan.approvalRequired, true);
  assert.equal(plan.decision, "approval-required");
  assert.match(plan.approvalPrompt, /Approve before writing/);
  assert.ok(plan.checklist.some((item) => item.label === "Approval boundary" && item.status === "required"));
  assert.deepEqual(plan.validation, []);
});

test("keeps meeting follow-up as draft-only", async () => {
  const fixture = parseFixture(JSON.parse(await readFile(resolve("fixtures/meeting-followup.json"), "utf8")));
  const plan = createPlan(fixture);
  assert.equal(plan.risk, "draft-only");
  assert.equal(plan.approvalRequired, false);
  assert.equal(plan.decision, "safe-to-review");
  assert.ok(plan.checklist.some((item) => item.label === "Approval boundary" && item.status === "satisfied"));
  assert.deepEqual(plan.validation, []);
});

test("keeps contact lookup read-only", async () => {
  const fixture = parseFixture(JSON.parse(await readFile(resolve("fixtures/contact-lookup.json"), "utf8")));
  const plan = createPlan(fixture);
  assert.equal(plan.risk, "read-only");
  assert.equal(plan.approvalRequired, false);
  assert.equal(plan.decision, "safe-to-review");
  assert.match(plan.approvalPrompt, /Read only/);
  assert.match(plan.rollback, /No rollback needed/);
  assert.ok(plan.checklist.some((item) => item.label === "Approval boundary" && item.status === "satisfied"));
  assert.deepEqual(plan.validation, []);
});

test("uses read access language when a contact lookup explicitly requires approval", async () => {
  const fixture = parseFixture(JSON.parse(await readFile(resolve("fixtures/contact-lookup-approval.json"), "utf8")));
  const plan = createPlan(fixture);
  const approvalBoundary = plan.checklist.find((item) => item.label === "Approval boundary");

  assert.equal(plan.risk, "read-only");
  assert.equal(plan.approvalRequired, true);
  assert.equal(plan.decision, "approval-required");
  assert.match(plan.approvalPrompt, /Approve read access/);
  assert.doesNotMatch(plan.approvalPrompt, /writ/i);
  assert.equal(approvalBoundary?.status, "required");
  assert.match(approvalBoundary?.detail ?? "", /read-only connector access/);
  assert.doesNotMatch(approvalBoundary?.detail ?? "", /writ/i);
});

test("CLI renders explicit read approval accurately in Markdown and JSON", () => {
  for (const format of ["markdown", "json"]) {
    const result = runCli("plan", "fixtures/contact-lookup-approval.json", "--format", format, "--fail-on", "forbidden");
    const semanticOutput = format === "markdown" ? result.stdout.replace(/\\([\\`*{}\[\]()<>#+\-.!_|])/g, "$1") : result.stdout;

    assert.equal(result.status, 0, format);
    assert.match(semanticOutput, /Approve read access/, format);
    assert.match(semanticOutput, /read-only connector access/, format);
    assert.doesNotMatch(semanticOutput, /before writing|connector write|write is proposed/i, format);
    assert.equal(result.stderr, "", format);
  }
});

test("uses draft-review language when a meeting follow-up explicitly requires approval", async () => {
  const fixture = parseFixture(JSON.parse(await readFile(resolve("fixtures/meeting-followup-approval.json"), "utf8")));
  const plan = createPlan(fixture);
  const approvalBoundary = plan.checklist.find((item) => item.label === "Approval boundary");

  assert.equal(plan.risk, "draft-only");
  assert.equal(plan.approvalRequired, true);
  assert.equal(plan.decision, "approval-required");
  assert.match(plan.approvalPrompt, /Approve review of the proposed meeting_followup draft/);
  assert.match(plan.approvalPrompt, /No external write or send is approved/);
  assert.doesNotMatch(plan.approvalPrompt, /before writing|writing to/i);
  assert.equal(approvalBoundary?.status, "required");
  assert.match(approvalBoundary?.detail ?? "", /before draft review/);
  assert.match(approvalBoundary?.detail ?? "", /no external write or send is approved/i);
});

test("CLI renders explicit draft approval accurately in Markdown and JSON", () => {
  for (const format of ["markdown", "json"]) {
    const result = runCli("plan", "fixtures/meeting-followup-approval.json", "--format", format, "--fail-on", "forbidden");
    const semanticOutput = format === "markdown" ? result.stdout.replace(/\\([\\`*{}\[\]()<>#+\-.!_|])/g, "$1") : result.stdout;

    assert.equal(result.status, 0, format);
    assert.match(semanticOutput, /Approve review of the proposed meeting_followup draft/, format);
    assert.match(semanticOutput, /No external write or send is approved/i, format);
    assert.doesNotMatch(semanticOutput, /before writing|writing to|connector write/i, format);
    assert.equal(result.stderr, "", format);
  }
});

test("Markdown output keeps fixture text inside its intended structure", () => {
  const fixture = parseFixture({
    ...minimalFixture,
    id: "fixture|#1",
    connector: "example|connector ~~strike~~",
    actor: "agent\n## Injected heading",
    target: "Example *target* | priority",
    reason: "Review [details](https://example.test)\n- misleading item ~~summary-struck~~",
    evidence: ["proof.md\n- misleading evidence ~~struck~~", "table|cell"],
    rollback: "Undo *carefully*\n## not a section",
    approval: { required: true, approver: "reviewer|owner\n- not a list item" }
  });
  const plan = createPlan(fixture);
  plan.checklist[0] = {
    status: "blocked",
    label: "Gate|label\n## heading ~~strike~~",
    detail: "Keep *one* table row\n| extra | cells | ~~struck~~"
  };
  plan.validation.push({
    severity: "warning",
    field: "payload|query\n## heading",
    message: "Expected [text]\n| extra | cells |"
  });

  const markdown = formatMarkdown(plan);
  const semanticMarkdown = markdown.replace(/\\([\\`*{}\[\]()<>#+\-.!_|~])/g, "$1");

  assert.deepEqual(
    markdown.match(/^## .+$/gm),
    ["## Summary", "## Approval Prompt", "## Payload Preview", "## Rollback", "## Evidence", "## Reviewer Checklist", "## Validation"]
  );
  assert.equal(markdown.match(/^- /gm)?.length, 2);
  assert.equal(markdown.match(/^\| /gm)?.length, 8);
  assert.match(semanticMarkdown, /agent ## Injected heading proposes contact_lookup/);
  assert.ok(markdown.includes("Review \\[details\\]\\(https://example\\.test\\) \\- misleading item"));
  assert.ok(markdown.includes("- proof\\.md \\- misleading evidence"));
  assert.ok(markdown.includes("reviewer\\|owner \\- not a list item"));
  assert.ok(markdown.includes("| blocked | Gate\\|label \\#\\# heading \\~\\~strike\\~\\~ | Keep \\*one\\* table row \\| extra \\| cells \\| \\~\\~struck\\~\\~ |"));
  assert.match(semanticMarkdown, /~~summary-struck~~/);
  assert.match(semanticMarkdown, /~~struck~~/);
  assert.ok(markdown.includes("\\~\\~strike\\~\\~"));
  assert.doesNotMatch(markdown, /~~/);
  assert.deepEqual(JSON.parse(markdown.match(/```json\n([\s\S]*?)\n```/)?.[1] ?? ""), fixture.payload);
});

test("blocks forbidden connector routes", async () => {
  const fixture = parseFixture(JSON.parse(await readFile(resolve("fixtures/forbidden.json"), "utf8")));
  const plan = createPlan(fixture);
  assert.equal(plan.risk, "forbidden");
  assert.equal(plan.decision, "blocked");
  assert.ok(plan.warnings.length > 0);
  assert.ok(plan.validation.some((issue) => issue.field === "payload.project"));
  assert.ok(plan.checklist.some((item) => item.status === "blocked"));
});

test("blocks uppercase and mixed-case forbidden connector routes", async () => {
  const baseFixture = JSON.parse(await readFile(resolve("fixtures/project-update-missing-approver.json"), "utf8"));

  for (const connector of ["PAYMENT-CHARGE-PROD-DELETE", "internal-Credential-Store-route"]) {
    const plan = createPlan(parseFixture({ ...baseFixture, connector }));
    assert.equal(plan.risk, "forbidden", connector);
    assert.equal(plan.decision, "blocked", connector);
  }
});

test("does not flag benign connector identifiers containing forbidden terms", async () => {
  const baseFixture = JSON.parse(await readFile(resolve("fixtures/project-update-missing-approver.json"), "utf8"));

  for (const connector of ["payment-chargeback", "credential-storefront", "delete-production-audit"]) {
    const plan = createPlan(parseFixture({ ...baseFixture, connector }));
    assert.equal(plan.risk, "write-after-approval", connector);
    assert.equal(plan.decision, "approval-required", connector);
  }
});

test("validates task creation payloads", async () => {
  const fixture = parseFixture(JSON.parse(await readFile(resolve("fixtures/task-create.json"), "utf8")));
  const plan = createPlan(fixture);
  assert.equal(plan.risk, "write-after-approval");
  assert.equal(plan.decision, "approval-required");
  assert.deepEqual(plan.validation, []);
});

test("requires approver metadata for write-after-approval handoffs", async () => {
  const fixture = parseFixture(JSON.parse(await readFile(resolve("fixtures/project-update-missing-approver.json"), "utf8")));
  const plan = createPlan(fixture);
  assert.equal(plan.risk, "write-after-approval");
  assert.equal(plan.decision, "approval-required");
  assert.ok(plan.validation.some((issue) => issue.field === "approval.approver" && issue.severity === "warning"));
  assert.ok(plan.checklist.some((item) => item.label === "Approver trace" && item.status === "required"));
});

test("reports incomplete payload fields without throwing", async () => {
  const fixture = parseFixture(JSON.parse(await readFile(resolve("fixtures/missing-payload-field.json"), "utf8")));
  const plan = createPlan(fixture);
  assert.equal(plan.risk, "write-after-approval");
  assert.equal(plan.decision, "blocked");
  assert.ok(plan.validation.some((issue) => issue.field === "payload.assignee"));
  assert.ok(plan.warnings.some((warning) => warning.includes("Payload is missing")));
  assert.ok(plan.checklist.some((item) => item.label === "Payload validation" && item.status === "blocked"));
});

test("CLI can fail on validation errors before connector execution", () => {
  const result = spawnSync(
    process.execPath,
    [
      "dist/src/cli.js",
      "plan",
      "fixtures/missing-payload-field.json",
      "--format",
      "json",
      "--fail-on",
      "forbidden",
      "--fail-on-validation",
      "error"
    ],
    { encoding: "utf8" }
  );

  assert.equal(result.status, 1);
  assert.match(result.stdout, /payload.assignee/);
});

test("CLI validation gate can be disabled for exploratory rehearsal", () => {
  const result = spawnSync(
    process.execPath,
    [
      "dist/src/cli.js",
      "plan",
      "fixtures/missing-payload-field.json",
      "--format",
      "json",
      "--fail-on",
      "forbidden",
      "--fail-on-validation",
      "off"
    ],
    { encoding: "utf8" }
  );

  assert.equal(result.status, 0);
  assert.match(result.stdout, /payload.assignee/);
});

test("CLI rejects malformed options instead of silently using permissive defaults", () => {
  const malformedOptions = [
    ["--fail-on", "write-after-approva"],
    ["--fail-on"],
    ["--fail-on-validation", "warn"],
    ["--fail-on-validation"],
    ["--format", "yaml"],
    ["--format"],
    ["--unknown-option"],
    ["unexpected-argument"]
  ];

  for (const option of malformedOptions) {
    const result = runCli("plan", "fixtures/crm-note.json", ...option);
    assert.equal(result.status, 2, option.join(" "));
    assert.equal(result.stdout, "", option.join(" "));
    assert.match(result.stderr, /Usage:/, option.join(" "));
  }
});

test("CLI preserves every documented risk threshold", () => {
  const expectedStatus = new Map([
    ["read-only", 1],
    ["draft-only", 1],
    ["write-after-approval", 1],
    ["forbidden", 0]
  ]);

  for (const [threshold, status] of expectedStatus) {
    const result = runCli(
      "plan",
      "fixtures/crm-note.json",
      "--format",
      "json",
      "--fail-on",
      threshold,
      "--fail-on-validation",
      "off"
    );
    assert.equal(result.status, status, threshold);
    assert.match(result.stdout, /"risk": "write-after-approval"/, threshold);
    assert.equal(result.stderr, "", threshold);
  }
});

test("CLI preserves every documented validation gate", () => {
  const expectedStatus = new Map([
    ["off", 0],
    ["warning", 1],
    ["error", 0]
  ]);

  for (const [gate, status] of expectedStatus) {
    const result = runCli(
      "plan",
      "fixtures/project-update-missing-approver.json",
      "--format",
      "json",
      "--fail-on",
      "forbidden",
      "--fail-on-validation",
      gate
    );
    assert.equal(result.status, status, gate);
    assert.match(result.stdout, /"severity": "warning"/, gate);
    assert.equal(result.stderr, "", gate);
  }
});

test("CLI rejects malformed options without emitting a plan", () => {
  const invalidArguments = [
    ["--unknown"],
    ["--format"],
    ["--fail-on"],
    ["--format", "xml"],
    ["--fail-on", "never"]
  ];

  for (const args of invalidArguments) {
    const result = runCli("plan", "fixtures/meeting-followup.json", ...args);
    assert.equal(result.status, 2, args.join(" "));
    assert.match(result.stderr, /Error:|Usage:/, args.join(" "));
    assert.match(result.stderr, /Usage: connector-action-rehearsal plan/, args.join(" "));
    assert.equal(result.stdout, "", args.join(" "));
  }
});
