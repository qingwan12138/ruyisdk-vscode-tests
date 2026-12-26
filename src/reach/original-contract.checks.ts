import test from "node:test";
import assert from "node:assert/strict";
import { decodeUI } from "./contract";
import * as contract from "./original-contract";
import { fromDisk } from "../explore/bundle";

// A direct check of an Issue must not inherit the conditions of its deeper probe.
const cases = {
  I312: [
    "selectPackage",
    "install",
    "observeTransfer",
    "cancel",
    "readNotice",
    "readDetails",
    "checkState",
    "verify",
  ],
  I313: [
    "selectPackage",
    "install",
    "observeTransfer",
    "inspectRow",
    "waitForFinish",
    "checkState",
    "verify",
  ],
};
const source = (id: keyof typeof cases, seq: string[]) =>
  "export async function " +
  id +
  "(ui: Driver): Promise<void> {\n" +
  seq.map((x) => "  await ui." + x + "();").join("\n") +
  "\n}";
const fixture = (id: keyof typeof cases) =>
  source(
    id,
    cases[id].flatMap((x) =>
      [
        "selectPackage",
        "observeTransfer",
        "readNotice",
        "readDetails",
        "inspectRow",
        "waitForFinish",
        "checkState",
      ].includes(x)
        ? [x, "capture"]
        : [x],
    ),
  );
test("decode reviewed Issue steps separately from controlled probe steps", () => {
  const grammar = decodeUI;
  assert.equal(
    typeof grammar,
    "function",
    "Missing reusable safe parser for direct Issue scripts",
  );
  for (const id of ["I312", "I313"] as const) {
    const script = fixture(id);
    assert.deepEqual(
      grammar(id, script, cases[id]).filter((x: string) => x !== "capture"),
      cases[id],
    );
    for (const invalid of [
      script.replace("await ui.verify();", ""),
      script.replace("install()", "install(2)"),
      script.replace("ui.install()", "ui.rewrite()"),
      script.replace("ui.install()", "ui.install(); process.exit(1)"),
      script + ";",
    ]) {
      assert.throws(() => grammar(id, invalid, cases[id]));
    }
  }
});
test("Issue intake locks the original environment and never confuses a new ticket with an approved one", () => {
  const b = fromDisk();
  const ids = contract.readIssueIds(
    "https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/312,#313",
  );
  assert.deepEqual(ids, [312, 313]);
  for (const invalid of [
    "312,312",
    "all",
    "https://github.com/other/other/issues/312",
    "0",
    "312;echo",
    "313/../312",
    "0312",
    "312,",
    "https://github.com/ruyisdk/ruyisdk-vscode-extension/pull/312",
  ])
    assert.throws(() => contract.readIssueIds(invalid));
  for (const id of ["I312", "I313"] as const) {
    const t = b.tickets.find((r) => r.ref === id)!;
    assert.equal(contract.qualify(t).ready, true);
    for (const patch of [
      { state: "closed" as const },
      { digest: "0".repeat(64) },
      { sections: t.sections.slice(1) },
      { updated: "2027-01-01T00:00:00Z" },
      { ref: "I115" },
    ])
      assert.equal(contract.qualify({ ...t, ...patch }).ready, false);
    const lowered = contract.compileOriginal(id, fixture(id)),
      task = contract.restoreOriginal(id, lowered.spec);
    assert.deepEqual(task, lowered);
    assert.equal(task.job.host, "1.134.0");
    assert.equal(task.job.cli, "0.56.0-beta.20261217");
    assert.equal(task.job.version, "0.1.9-beta.1");
    assert.equal(task.job.backend, "real");
    assert.equal(task.job.recipe, id === "I312" ? "cancel" : "busy");
    assert.throws(() =>
      contract.restoreOriginal(id === "I312" ? "I313" : "I312", lowered.spec),
    );
    assert.throws(() =>
      contract.compileOriginal(
        id,
        fixture(id).replace(
          "await ui.checkState();\n  await ui.capture();",
          "await ui.checkState();",
        ),
      ),
    );
    assert.throws(() => contract.restoreOriginal(id, lowered.spec + "0"));
    assert.throws(() => contract.restoreOriginal(id, "live"));
    if (id === "I313")
      assert.throws(() =>
        contract.compileOriginal(
          id,
          fixture(id).replace(
            "await ui.waitForFinish();\n  await ui.capture();",
            "await ui.waitForFinish();",
          ),
        ),
      );
  }
});
test("direct intake uses explicit targets and does not permit combining UI, fixture or host jobs", () => {
  const resolve = contract.selectIssue;
  assert.equal(
    typeof resolve,
    "function",
    "CLI cannot bind an original Issue yet",
  );
  const program = contract.compileOriginal("I312", fixture("I312"));
  const params = {
    case: program.id,
    version: program.job.version,
    backend: "real",
    "ruyi-version": program.job.cli,
  };
  assert.deepEqual(resolve("ui", params, program.spec, false), program);
  assert.equal(
    resolve("ui", { case: "PKG-312", backend: "real" }, undefined, false),
    undefined,
  );
  for (const patch of [
    { case: "P3-ISSUE-313" },
    { case: "PKG-312" },
    { backend: "fixture" },
    { version: "0.1.8" },
    { "ruyi-version": "0.55.0" },
    { vsix: "local" },
    { module: "packages" },
    { commit: "HEAD" },
  ])
    assert.throws(() =>
      resolve("ui", { ...params, ...patch }, program.spec, false),
    );
  assert.throws(() => resolve("ui", params, undefined, false));
  assert.throws(() => resolve("ui", params, program.spec, true));
  assert.throws(() => resolve("host", params, program.spec, false));
});
