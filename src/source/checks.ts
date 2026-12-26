import { test } from "node:test";
import assert from "node:assert/strict";
import {
  i18nDefects,
  decline,
  finiteProgress,
  judgeRelease,
} from "./contracts";

test("translation audit reports key drift, missing placeholders, repetitions and broken line counts", () => {
  const en = { "x {0} {0}\n": "x {0} {0}\n" };
  assert.deepEqual(i18nDefects(en, { "x {0} {0}\n": "译 {0} {0}\n" }), []);
  for (const invalid of [
    {},
    { "x {0} {0}\n": "译 {0} {1}\n" },
    { "x {0} {0}\n": "译 {0} {0}" },
    { extra: "x" },
  ] as Record<string, string>[])
    assert.ok(i18nDefects(en, invalid).length);
  assert.doesNotThrow(() =>
    decline(
      { extra: "keep", existing: "same" },
      { extra: "keep", existing: "same", added: "new" },
      "added",
      "new",
    ),
  );
  assert.throws(() =>
    decline(
      { extra: "keep", existing: "same" },
      { existing: "same", added: "new" },
      "added",
      "new",
    ),
  );
});
test("progress guard does not accept malformed time, overflow, early completion, regressions or unknown total", () => {
  finiteProgress({
    message: "Downloaded 10 MiB (3s remaining)",
    current: 50,
    previous: 25,
    complete: false,
  });
  for (const x of [
    { current: 20 },
    { current: 100 },
    { current: 101, complete: true },
    { current: NaN },
    { message: "Infinityh NaNm NaNs remaining" },
    { message: "-2s remaining" },
    { message: "NaN B" },
  ])
    assert.throws(() =>
      finiteProgress({
        message: "test",
        current: 50,
        previous: 25,
        complete: false,
        ...x,
      }),
    );
});
test("version contract cannot pass with only one matching copy of a manifest", () => {
  const a = {
    version: "0.1.9-beta.1",
    engines: { node: ">=22.12.0", vscode: "^1.88.0" },
    devDependencies: { "@vscode/test-electron": "^3.1.0" },
  };
  const lock = {
    version: a.version,
    packages: {
      "": a,
      "node_modules/@vscode/test-electron": { version: "3.1.0" },
    },
  };
  judgeRelease(a, lock);
  assert.throws(() => judgeRelease(a, { ...lock, version: "0.1.8" }));
  assert.throws(() =>
    judgeRelease(a, {
      ...lock,
      packages: { ...lock.packages, "": { ...a, version: "0.1.8" } },
    }),
  );
});

import { event } from "./fixtures";
import { expected, missing } from "./run";
import { record, Trial } from "./records";
import { source } from "./reference";
test("source runs distinguish assertion, unavailable host, missing evidence, script and duplicate variants", async () => {
  const probe = (f: () => void) => record("S005", "probe", "tool", f);
  assert.equal((await probe(() => assert.fail("failed"))).status, "fail");
  assert.equal(
    (
      await probe(() => {
        throw Error("ENOENT");
      })
    ).status,
    "environment",
  );
  assert.equal(
    (
      await probe(() => {
        throw Error("bad selector");
      })
    ).status,
    "script",
  );
  assert.equal((await probe(() => {})).status, "insufficient");
  const all = Object.entries(expected).flatMap(([id, n]) =>
    Array.from({ length: n }, (_, i) => ({ id, variant: String(i) }) as Trial),
  );
  assert.deepEqual(missing(all), []);
  assert.deepEqual(missing(all.slice(1)), ["S002"]);
  all.at(-1)!.variant = all.at(-2)!.variant;
  assert.deepEqual(missing(all), ["S047"]);
  assert.throws(() => source("../unsafe.js"));
});
test("download samples preserve the Ruyi protocol and never manufacture success on an error", () => {
  const incomplete = JSON.parse(event(4, null)),
    failed = JSON.parse(event(4, 4, 2, "aborted")),
    done = JSON.parse(event(4, 4, 2));
  assert.equal(incomplete.total_bytes, null);
  assert.equal(incomplete.done, false);
  assert.equal(failed.done, false);
  assert.equal(failed.error, "aborted");
  assert.equal(done.done, true);
  assert.ok(
    failed.req_id &&
      failed.req_id === done.req_id &&
      done.req_id !== incomplete.req_id,
  );
});

import { singleTerminal, onlySelected, exclusiveInstall } from "./operations";
test("command contracts detect conflicting notices, late launches and preview reuse", () => {
  singleTerminal(["success"], "success");
  assert.throws(() => singleTerminal(["error", "cancel"], "cancel"));
  assert.throws(() => singleTerminal(["failure"], "cancel"));
  assert.throws(() => singleTerminal([], "success"));
  exclusiveInstall({ starts: 1, ended: true, cleared: true });
  for (const starts of [0, 2])
    assert.throws(() =>
      exclusiveInstall({ starts, ended: true, cleared: true }),
    );
  assert.throws(() =>
    exclusiveInstall({ starts: 1, ended: false, cleared: true }),
  );
  const document = {
    content: "first\nsecond",
    language: "text",
    preview: false,
  };
  onlySelected([document], document.content);
  assert.throws(() => onlySelected([document], "first"));
  assert.throws(() =>
    onlySelected([{ ...document, preview: true }], document.content),
  );
  assert.throws(() => onlySelected([document, document], document.content));
});

import { checkSuggestions, verifyUpdateErrors } from "./setup";
test("a missing or stale suggestion is never a match and every candidate failure stays attributable", () => {
  checkSuggestions([], undefined);
  checkSuggestions(["Update Ruyi to 0.56.0"], "0.56.0");
  assert.throws(() => checkSuggestions(["Update Ruyi to 0.54.0"], "0.55.0"));
  assert.throws(() => checkSuggestions(["Update Ruyi to 0.55.0"], undefined));
  assert.throws(() => checkSuggestions(["0.56.0", "0.56.0"], "0.56.0"));
  const msg = "Failed to update Ruyi using pipx.\nreason-1\nreason-2";
  verifyUpdateErrors(msg, "pipx", "update", 2);
  assert.throws(() => verifyUpdateErrors(msg, "pipx", "install", 2));
  assert.throws(() => verifyUpdateErrors(msg, "pipx", "update", 3));
  assert.throws(() =>
    verifyUpdateErrors(msg.replaceAll("\n", " "), "pipx", "update", 2),
  );
});

import { judgeCandidates, checkPostCreate } from "./venv";
test("venv selection keeps the exact versions and verifies both sides of auto-discovery", () => {
  const eligible = ["gnu@2", "gnu@1", "llvm@7"];
  judgeCandidates(eligible, eligible);
  assert.throws(() => judgeCandidates(eligible.slice(1), eligible));
  assert.throws(() => judgeCandidates([...eligible, "gnu@3"], eligible));
  assert.throws(() => judgeCandidates([...eligible, "gnu@2"], eligible));
  checkPostCreate(true, ["ruyi.venv.refresh"], []);
  checkPostCreate(
    false,
    [],
    ["The newly created venv will not be detected automatically."],
  );
  assert.throws(() => checkPostCreate(true, [], []));
  assert.throws(() => checkPostCreate(false, ["ruyi.venv.refresh"], []));
  assert.throws(() => checkPostCreate(false, [], ["missing"]));
});

import { validateTree } from "./search";
test("S043–S044 reject stale names, quantities and empty-state claims", () => {
  const ok = {
    message: "Searching 'F'",
    query: "F",
    categories: ["extra"],
    names: ["fresh"],
    descriptions: ["1 package"],
  };
  validateTree(ok, ok);
  for (const wrong of [
    { query: "old" },
    { message: "Failed to load packages." },
    { names: ["old"] },
    { descriptions: ["0 packages"] },
    { categories: [] },
  ])
    assert.throws(() => validateTree({ ...ok, ...wrong }, ok));
});

import { validateResolution } from "./cleanup";
import { validateChildEnvironment, verifyVersionProbe } from "./operations";
test("venv validation must name a refused path and the deletion condition before reporting success", () => {
  const target = "/space/tree";
  const msg =
    "Cannot remove " +
    target +
    " as a virtual environment: the target must be inside the workspace, must not contain a workspace folder, and bin/ruyi-activate must be a file.";
  validateResolution(target, msg);
  for (const wrong of [
    "unknown",
    msg.replace(target, "/else"),
    msg.replace("workspace", "home"),
    msg.replace("bin/ruyi-activate", "bin/file"),
  ])
    assert.throws(() => validateResolution(target, wrong));
});
test("CLI subprocess checks preserve the host environment, version probe checks terminal and retry states", () => {
  const original = { RUYI_OVERRIDE_FETCHER: "custom", P3_SENTINEL: "control" };
  const child = {
    ...original,
    RUYI_OVERRIDE_FETCHER: "requests",
    RUYI_EXPERIMENTAL: "1",
  };
  validateChildEnvironment(original, [child, child]);
  for (const bad of [
    [child],
    [original, child],
    [child, { ...child, P3_SENTINEL: "bad" }],
  ])
    assert.throws(() => validateChildEnvironment(original, bad));
  assert.throws(() => validateChildEnvironment(child, [child, child]));
  verifyVersionProbe(2, 2, true, 0);
  for (const args of [
    [1, 2, true, 0],
    [2, 3, true, 0],
    [2, 2, false, 0],
    [2, 2, true, 1],
  ] as const)
    assert.throws(() => verifyVersionProbe(args[0], args[1], args[2], args[3]));
});
