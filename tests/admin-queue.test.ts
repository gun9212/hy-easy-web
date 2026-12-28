import assert from "node:assert/strict";
import { it } from "node:test";
import { queueErrorLabel } from "../src/components/admin/admin-tables";
import { ContactSuspectedError } from "../src/lib/classifier";

it("the admin queue explains a posting held for a possible contact detail, and keeps unknown codes readable", () => {
  // The collector stores the error's message, so the label must match the code it really writes.
  assert.match(queueErrorLabel(new ContactSuspectedError().message), /직접 분류/);
  assert.equal(queueErrorLabel(null), "대기 중");
  assert.equal(queueErrorLabel("MODEL_STOP_max_tokens"), "MODEL_STOP_max_tokens");
});
