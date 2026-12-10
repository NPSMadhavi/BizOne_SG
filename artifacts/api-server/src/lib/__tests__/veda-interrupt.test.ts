/** Turn after a barge-in. Run: npx tsx src/lib/__tests__/veda-interrupt.test.ts */
import assert from "node:assert/strict";
import { INTERRUPTED_MARKER, interruptedContextLine } from "../veda-interrupt.ts";

assert.equal(interruptedContextLine(undefined), "");
assert.equal(interruptedContextLine(false), "");
assert.equal(interruptedContextLine("yes please"), "");
const line = interruptedContextLine(true);
assert.ok(line.startsWith(INTERRUPTED_MARKER));
assert.match(line, /directly/);
assert.match(line, /Do not mention the interruption/);
assert.equal(interruptedContextLine("true"), line);
console.log("veda-interrupt: ok");
