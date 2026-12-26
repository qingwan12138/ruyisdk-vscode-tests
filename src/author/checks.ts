import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSource, freeze, induce } from "./guard";
import { judge } from "./judge";

test("untrusted TypeScript cannot import modules, read secrets, alter assertions or escape the action budget", () => {
  for (const code of [
    "require('child_process')",
    "process.env",
    "t['fill']('input','x')",
    "t.constructor",
    "while(true){}",
    "await fetch('somewhere')",
    "return",
    "t.equal('a','a')",
    "await t.index()",
  ])
    assert.throws(() =>
      checkSource(
        "export async function scenario(t: SearchDriver): Promise<void> { " +
          code +
          "; }",
      ),
    );
  assert.throws(() => freeze("", ""));
  assert.throws(() => induce("export {};"));
});
test("trusted search oracle requires independent real index matches, no transient false empty, literal empty search, restored roots", () => {
  const initial = {
    message: "",
    roots: ["emulator", "tools"],
    children: [],
    falseEmpty: false,
  };
  const match = {
    message: "Searching 'QeMu'",
    roots: ["emulator"],
    children: [],
    falseEmpty: false,
  };
  const expanded = { ...match, children: ["qemu-x"] };
  const absent = {
    message: "Searching 'zZ-P3-Not-In-Index-491': No results found.",
    roots: [],
    children: [],
    falseEmpty: false,
  };
  const sample = { start: initial, match, expanded, absent, restored: initial };
  const catalog = [
    { category: "emulator", name: "qemu-x" },
    { category: "tools", name: "other" },
  ];
  judge(catalog, sample);
  for (const p of [
    { match: { ...match, message: "Searching 'qemu'" } },
    { expanded: { ...expanded, falseEmpty: true } },
    { expanded: match },
    { restored: absent },
    { absent: match },
  ])
    assert.throws(() => judge(catalog, { ...sample, ...p }));
  assert.throws(() => judge([], sample));
});

import fs from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import ts from "typescript";
import { compileSource } from "./guard";
import { drive, type Assertion } from "./sandbox";
const source = JSON.parse(
  fs.readFileSync("docs/p3-6/author/original.json", "utf8"),
).typescript as string;
test("original Codex patch typechecks; locators are the only editable spans across three rounds", () => {
  const a = compileSource(source);
  assert.equal(a.assertions.length, 13);
  const fault = induce(source);
  assert.equal(freeze(fault, source).assertionHash, a.assertionHash);
  for (const edit of [
    source.replace("QeMu", "qemu"),
    source.replace("false", "true"),
    source.replace('t.equal(start.message, "");', ""),
    source.replace("t.confirm()", "t.index()"),
    source.replace("t.index()", "process.env"),
    source.replace("t.index()", "t.constructor()"),
    source.replace("const index", "let index"),
  ])
    assert.throws(() => freeze(fault, edit));
});
for (const route of ["requested", "canonical", "alias"])
  test(
    "isolated child runs frozen TypeScript with an in-memory unit driver and no credentials · " +
      route,
    async (t) => {
      const temp = fs.mkdtempSync(join(tmpdir(), "p3-test-"));
      try {
        const realDir = join(temp, "test scripts");
        fs.mkdirSync(realDir);
        const script = join(realDir, "candidate.cjs");
        fs.writeFileSync(join(realDir, "neighbour.cjs"), "not-readable");
        const alias = join(temp, "alias");
        if (route === "alias")
          fs.symlinkSync(
            realDir,
            alias,
            process.platform === "win32" ? "junction" : "dir",
          );
        fs.writeFileSync(
          script,
          ts.transpileModule(source, {
            compilerOptions: {
              target: ts.ScriptTarget.ES2022,
              module: ts.ModuleKind.CommonJS,
            },
          }).outputText,
        );
        const checks: Assertion[] = [];
        const index = [
          { category: "tools", name: "another" },
          { category: "emulator", name: "qemu-x" },
        ];
        const real = fs.realpathSync.native(script);
        t.diagnostic("temporary path alias=" + String(real !== script));
        await drive(
          route === "canonical"
            ? real
            : route === "alias"
              ? join(alias, "candidate.cjs")
              : script,
          13,
          async (op, args) => {
            if (op === "index") return index;
            if (op !== "observe") return;
            const s = args[0],
              active = s === "match" || s === "expanded";
            return {
              roots:
                s === "absent"
                  ? []
                  : active
                    ? ["emulator"]
                    : ["emulator", "tools"],
              message:
                s === "absent"
                  ? "Searching 'zZ-P3-Not-In-Index-491': No results found."
                  : active
                    ? "Searching 'QeMu'"
                    : "",
              children: s === "expanded" ? ["qemu-x"] : [],
              falseEmpty: false,
            };
          },
          checks,
        );
        assert.ok(checks.length === 13 && checks.every((x) => x.matches));
      } finally {
        fs.rmSync(temp, { recursive: true, force: true });
      }
    },
  );

import { decide, ensureRun } from "./evidence";
test("a repair needs a visible control and the exact locator miss; stop on assertions or the third repair", () => {
  const f = { status: "script", eligibleLocator: true };
  assert.equal(decide(f, 0, "original", false, false), "repair");
  assert.equal(decide(f, 3, "original", false, false), "stop");
  assert.equal(
    decide({ ...f, eligibleLocator: false }, 0, "original", false, false),
    "stop",
  );
  assert.equal(
    decide({ ...f, status: "failed" }, 0, "original", false, false),
    "repeat",
  );
  assert.equal(
    decide({ ...f, status: "failed" }, 0, "original", false, true),
    "stop",
  );
  assert.equal(
    decide({ status: "passed" }, 0, "original", false, false),
    "drill",
  );
  assert.equal(decide({ status: "passed" }, 1, "drill", false, false), "done");
  assert.equal(
    decide(
      { status: "environment", transient: true },
      0,
      "original",
      true,
      false,
    ),
    "stop",
  );
  assert.equal(
    decide(
      { status: "environment", transient: true },
      0,
      "original",
      false,
      false,
    ),
    "retry",
  );
  assert.equal(
    decide({ status: "blocked" }, 0, "original", false, false),
    "stop",
  );
  assert.throws(() => ensureRun({ head_sha: "wrong" }, "x", "y", "2"));
});

import { expected } from "./judge";
import { readPackageIndex } from "./index";
test("Packages queries the full index explicitly, archives source and never drops another binary category", () => {
  const rows = [
    { ty: "pkglistoutput-v1", category: "emulator", name: "qemu-a" },
    { ty: "pkglistoutput-v1", category: "source", name: "qemu" },
    { ty: "pkglistoutput-v1", category: "board-util", name: "wlink" },
    { ty: "pkglistoutput-v1", category: "new-category", name: "new-tool" },
  ];
  const { raw, packages } = readPackageIndex((...args) => {
    assert.deepEqual(args, ["list", "--name-contains", ""]);
    return rows;
  });
  assert.equal(raw.length, 4);
  assert.equal(packages.length, 3);
  assert.deepEqual(expected(packages), {
    categories: ["board-util", "emulator", "new-category"],
    packages: ["qemu-a"],
  });
  assert.throws(() =>
    expected([...packages, { category: "extra", name: "qemu-b" }]),
  );
  assert.throws(() =>
    readPackageIndex(() => [...rows, { ...rows[0], name: null }]),
  );
});

import {
  editorOnly,
  indexRevisions,
  controlAfter,
  matchReports,
} from "./comparison";
test("a separate index comparison needs exactly the same confirmed editor discrepancy and may never count as live", () => {
  const row = { category: "editor", name: "ruyisdk-ide" };
  const labels = ["emulator", "extra"];
  const a = { start: { roots: labels }, restored: { roots: labels } };
  assert.equal(editorOnly([row], a, [...labels, "editor"]), true);
  assert.equal(editorOnly([row], a, [...labels, "editor", "new"]), false);
  assert.equal(editorOnly([], a, [...labels, "editor"]), false);
  const r = {
    index: "live",
    lane: "original",
    status: "failed",
    editor: true,
    commit: "same",
    run: "2",
    revision: "same",
    passed: 13,
    assertionCount: 13,
  };
  assert.equal(controlAfter([r]), null);
  assert.equal(controlAfter([r, r]), null);
  assert.equal(controlAfter([{ ...r, run: "1" }, r]), "editor-added");
  assert.equal(controlAfter([{ ...r, run: "1", passed: 12 }, r]), null);
  assert.equal(
    controlAfter([
      { ...r, run: "1" },
      { ...r, index: "editor-added" },
    ]),
    "before-editor",
  );
  assert.equal(
    controlAfter([{ ...r, index: "before-editor", lane: "drill" }]),
    null,
  );
  assert.equal(Object.keys(indexRevisions).length, 2);
  assert.deepEqual(
    matchReports(
      [
        { number: 272, body: "board-util/wlink" },
        { number: 800, body: "missing editor/ruyisdk-ide" },
        { number: 900, pull_request: {}, body: "editor/ruyisdk-ide" },
      ],
      true,
    ),
    [800],
  );
});

import { compiledHash, assertCandidates } from "./integrity";
import { sha } from "../planner/input";
test("independent build digest, original and repaired sources must match the frozen candidate and its live trial", () => {
  assert.equal(
    compiledHash(source),
    "be2524e0a8d7801cb156a8b444e9b41e988c7e5424278558748576383632f2ae",
  );
  const bad = induce(source),
    fixed = checkSource(bad).rewritten('"input[type=text]"');
  const rec = (typescript: string) => ({
    typescript,
    sourceHash: sha(typescript),
    provider: "codex-cli",
    stage: "repair",
  });
  assert.doesNotThrow(() => assertCandidates(source, bad, fixed, rec(fixed)));
  assert.throws(() => assertCandidates(source, bad, fixed, rec(source)));
  const risky = fixed.replace("false", "true");
  assert.throws(() => assertCandidates(source, bad, risky, rec(risky)));
  assert.throws(() => assertCandidates(source, bad, bad, rec(bad)));
});
