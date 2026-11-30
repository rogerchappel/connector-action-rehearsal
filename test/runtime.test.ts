import assert from "node:assert/strict";
import test from "node:test";
import { nodeVersionError } from "../src/runtime.js";

test("rejects Node.js versions below the minimum", () => {
  assert.equal(nodeVersionError("v21.9.0"), "Node.js 22 or newer is required (running v21.9.0).");
});

test("accepts the minimum and newer Node.js major versions", () => {
  assert.equal(nodeVersionError("v22.0.0"), undefined);
  assert.equal(nodeVersionError("v23.5.1"), undefined);
  assert.equal(nodeVersionError("v24.1.2"), undefined);
});

test("rejects malformed Node.js version strings", () => {
  for (const version of ["unknown", "22", "v22", "v22.x.0", ""]){
    assert.equal(nodeVersionError(version), `Node.js 22 or newer is required (running ${version}).`);
  }
});
