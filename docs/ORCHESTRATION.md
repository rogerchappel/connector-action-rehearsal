# Orchestration

Use this skill before any agent proposes connector writes to CRMs, project managers, inboxes, or publishing tools.

1. Capture the intended action in a local JSON fixture.
2. Run `connector-action-rehearsal plan <fixture> --format markdown`.
3. Review the risk level and approval prompt. The plan is a local rehearsal artifact; it does not verify that the target exists or is reachable, nor independently validate an approver's authority or the validity of an approval.
4. Attach the plan to the handoff, PR, or approval request as context, not as proof of target readiness or authorization.
5. Verify the target and approval through the systems and controls of the separate workflow that will execute the action.
6. Execute live connector actions only through a separate approved workflow.

The CLI never calls external services and never handles credentials.
