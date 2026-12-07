# connector-action-rehearsal

`connector-action-rehearsal` turns connector write intentions into deterministic dry-run approval plans. It is designed for agent builders who need local evidence before writing to CRMs, project managers, inboxes, or publishing surfaces.

Node.js 22 or newer is required. CI verifies the package on Node.js 22 and 24.

## Quickstart

Until a registry release is available, build and install the package tarball
from a clean checkout into a disposable local prefix:

```bash
npm ci
npm run release:check
mkdir -p .local
npm pack --pack-destination .local
npm install --prefix .local ./.local/connector-action-rehearsal-*.tgz
./.local/node_modules/.bin/connector-action-rehearsal plan fixtures/meeting-followup.json --format markdown
```

The examples below use `connector-action-rehearsal` for readability. Before a
registry release, invoke the concrete `.local/node_modules/.bin/connector-action-rehearsal`
path shown above. After a future npm registry release, a global or project-local
registry install may place that command on `PATH`; no registry package is
required by the pre-release workflow.

## CLI

```bash
connector-action-rehearsal plan fixtures/meeting-followup.json --format markdown
connector-action-rehearsal plan fixtures/contact-lookup.json --fail-on write-after-approval
connector-action-rehearsal plan fixtures/crm-note.json --format json --fail-on forbidden
connector-action-rehearsal plan fixtures/task-create.json --fail-on-validation warning
connector-action-rehearsal plan fixtures/project-update-missing-approver.json --fail-on-validation warning
```

The CLI fails closed on malformed arguments. Unknown options, missing option
values, and values outside the choices shown above print an error and usage
help to stderr, produce no plan, and exit with status `2`. This prevents a
misspelled CI gate from silently falling back to a less restrictive default.

## Fixture Shape

```json
{
  "id": "crm-note-001",
  "connector": "hubspot-notes",
  "action": "crm_note",
  "actor": "agent",
  "target": "ExampleCo opportunity",
  "reason": "Record reviewed implementation blockers.",
  "payload": {
    "title": "Implementation blockers",
    "body": "Customer asked for a security questionnaire before pilot approval."
  },
  "evidence": ["notes/example.md"],
  "rollback": "Remove the note if the reviewed content is incorrect.",
  "approval": {
    "required": true,
    "approver": "sales operations"
  }
}
```

`evidence`, `rollback`, and `approval` are optional. When present, `evidence`
must be an array of non-empty strings, `rollback` must be a non-empty string,
and `approval` must be an object with a boolean `required` field and an
optional non-empty string `approver`. Nested values are validated by type;
for example, `"required": "false"` is invalid and is not treated as `true`.
Setting `approval.required` to `true` gates every risk level. For a read-only
action, the generated prompt and checklist request approval for connector read
access; they do not imply that a write is proposed. For a draft-only action,
they request approval to review the proposed draft and state that no external
write or send is approved.

## Risk Levels

- `read-only`: no write proposed.
- `draft-only`: local or connector draft, no external send.
- `write-after-approval`: external mutation requires explicit approval.
- `forbidden`: route should not be executed.

## Payload Validation

The planner checks required payload fields for each supported action and includes validation diagnostics in Markdown and JSON output.

Markdown output renders fixture-controlled text as literal inline content: line
breaks are folded to spaces and Markdown punctuation is backslash-escaped. This
keeps headings, lists, and checklist or validation table rows structurally
stable while preserving the text for reviewers. The fenced payload preview is
serialized separately as formatted, valid JSON and is not Markdown-escaped.

- `contact_lookup`: `query`
- `crm_note`: `title`, `body`
- `task_create`: `title`, `assignee`, `due`
- `meeting_followup`: `recipient`, `subject`, `body`
- `email_draft`: `recipient`, `subject`, `body`
- `project_update`: `project`, `status`, `summary`

Incomplete payloads are still rendered so reviewers can see the proposed action, but plans with validation errors must not be executed.

Use `--fail-on-validation error` to make malformed fixtures fail CI while still printing the plan. Use `--fail-on-validation warning` for stricter release gates that require evidence paths. Use `--fail-on-validation off` only during exploratory authoring when an agent is still shaping the fixture.

## Reviewer Checklist

Every plan includes a reviewer checklist with five gates:

- payload validation
- evidence trace
- approval boundary
- approver trace
- rollback note

Checklist items are marked `satisfied`, `required`, or `blocked`. A `blocked` item means the connector action must not leave rehearsal. A `required` item means a reviewer needs to confirm or supply the missing context before execution in a separate approved workflow.

Write-after-approval fixtures should name `approval.approver`. Missing approver metadata is a warning by default and can fail stricter CI gates with `--fail-on-validation warning`.

## Limitations

This CLI does not execute connector actions, validate credentials, or guarantee rollback. A generated plan is a local rehearsal artifact: it does not check whether the named target exists or is reachable, and it does not independently establish that an approver is authorized or that an approval is valid. It produces evidence for a separate review and approval workflow; it is not proof of target readiness or permission.

## Safety Notes

Keep live connector writes in a separate approved workflow. Treat generated plans as evidence, not permission.

## Release Verification

```bash
npm run lint # TypeScript static analysis (strict compiler checks)
npm run check
npm test
npm run smoke
npm run package:smoke
npm run release:check
```

`npm run package:smoke` builds and packs the package in a disposable directory,
asserts the expected release files, installs the tarball into a local prefix,
and executes the installed `.bin` command. It verifies representative plan
output plus the help text and its documented exit status.
