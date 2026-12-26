import assert from "node:assert/strict";
import test from "node:test";
import { updateHost } from "./lab-update";
import {
  phases,
  profileSettings,
  profileSnapshot,
  stableMs,
  verifyStartup,
} from "./update-host-proof";

const capture = (value: object, indent = 0) =>
  profileSnapshot(Buffer.from(JSON.stringify(value, null, indent)));

test("the two VS Code 1.149 startup migrations reproduce each first-run file digest", () => {
  const oldProfile = {
    ...profileSettings,
    "workbench.colorTheme": "Default Light Modern",
    "extensions.autoUpdate": false,
  };
  const early = { ...oldProfile, "workbench.colorTheme": "Light Modern" };
  assert.equal(
    capture(oldProfile).sha256,
    "4eccc7b9690ca2b3f7938133b7d4448de869d709c99ff711710b9b2809a6b1a1",
  );
  assert.equal(
    capture(early).sha256,
    "74fdcc5935024aad5d2ca5c6737892f96366f695e8a3e61ee1bb7b44e5117323",
  );
  assert.equal(
    capture(profileSettings).sha256,
    "526a31e141535f91a053feed89359335c66f5f86b353f526ebdf298568a4ddde",
  );
  assert.deepEqual(capture(oldProfile).changed, [
    "extensions.autoUpdate",
    "workbench.colorTheme",
  ]);
  assert.deepEqual(capture(early).changed, ["extensions.autoUpdate"]);
});

test("startup requires stable bytes plus all known keys even before source activation", () => {
  const original = capture(profileSettings);
  const formatted = capture(profileSettings, 2);
  assert.notEqual(original.sha256, formatted.sha256);
  const first = { at: 1, profile: original };
  const second = { at: 251, profile: formatted };
  const last = { at: 251 + stableMs, profile: formatted };
  verifyStartup([first, second, last], formatted.sha256);
  assert.throws(() => verifyStartup([first], original.sha256));
  assert.throws(() => verifyStartup([first, last], formatted.sha256));
  assert.throws(() => verifyStartup([second, last], original.sha256));
  assert.throws(() =>
    verifyStartup([second, { ...last, at: last.at - 1 }], formatted.sha256),
  );
  for (const change of [
    { "ruyi.ruyiPath": "__update__" },
    { "ruyi.checkForUpdates": false },
    { "window.zoomLevel": undefined },
    { unknown: "unexpected private setting" },
    { "extensions.autoUpdate": false },
  ]) {
    const invalid = capture({ ...profileSettings, ...change });
    assert.deepEqual(invalid.changed, Object.keys(change));
    assert.ok(!JSON.stringify(invalid).includes("unexpected private setting"));
    // A forged empty change list must still fail against the complete key set.
    invalid.changed = [];
    assert.throws(() =>
      verifyStartup(
        [{ ...first, profile: invalid }, second, last],
        formatted.sha256,
      ),
    );
  }
});

test("S053 will not use an artifact path, a missing screenshot or an inconsistent host receipt", () => {
  const frames = phases.map((stage) => ({ stage, file: stage + ".png" }));
  const r = { status: "passed", actual: { frames } };
  const seen: string[] = [];
  const d = {
    json: (name: string) => (name === "results.json" ? r : r.actual),
    bytes(name: string) {
      seen.push(name);
      return Buffer.alloc(0);
    },
  };
  assert.throws(() => updateHost(d, r));
  assert.deepEqual(seen, ["prompt.png"]);
  seen.length = 0;
  frames[0].file = "../unknown.png";
  assert.throws(() => updateHost(d, r));
  assert.deepEqual(seen, []);
  assert.throws(() => updateHost({ ...d, json: () => r }, r));
  frames.pop();
  assert.throws(() => updateHost(d, r));
  assert.deepEqual(seen, []);
});
