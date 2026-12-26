import assert from "node:assert/strict";
import test from "node:test";
import { Blocked } from "../results";
import { hoverFile, verifyHoverSettings } from "./extract-settings";
const file = (s: string) => hoverFile(Buffer.from(s));
const user = file(
  '{/* isolated */"workbench.hover.delay":500,"ignored":"do-not-archive",}',
);
const verified = {
  key: "workbench.hover.delay",
  requested: 500,
  user,
  workspace: hoverFile(),
  scope: "user",
  effective: 500,
};
test("S048 JSONC reads just the hover scalar, rejects malformed, ambiguous or shadowed values", () => {
  assert.equal(user.value, 500);
  assert.doesNotMatch(JSON.stringify(user), /ignored|do-not-archive/);
  verifyHoverSettings(verified);
  verifyHoverSettings({ ...verified, workspace: file('{"other":true}') });
  for (const s of [
    "{",
    '{"workbench.hover.delay":"500"}',
    '{"workbench.hover.delay":-1}',
    '{"workbench.hover.delay":500,"workbench.hover.delay":1}',
    '{"workbench":{"hover":{"delay":1}}}',
  ])
    assert.throws(() => file(s), Blocked);
  for (const update of [
    { scope: "workspace" },
    { requested: 604800000 },
    { effective: 604800000 },
    { user: hoverFile() },
    { user: file('{"workbench.hover.delay":604800000}') },
    { workspace: file('{"workbench.hover.delay":600}') },
    { workspace: file('{"workbench.hover.delay":500}') },
  ])
    assert.throws(
      () => verifyHoverSettings({ ...verified, ...update }),
      Blocked,
    );
});
