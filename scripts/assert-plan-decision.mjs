import { readFileSync } from "node:fs";

const [file, expected] = process.argv.slice(2);
if (!file || !expected) {
  console.error("Usage: node scripts/assert-plan-decision.mjs <plan.json> <expected-decision>");
  process.exit(2);
}

const plan = JSON.parse(readFileSync(file, "utf8"));
if (plan.decision !== expected) {
  console.error(`Expected decision ${expected}, received ${plan.decision}`);
  process.exit(1);
}
