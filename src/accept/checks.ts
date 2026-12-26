import { test } from "node:test";
import assert from "node:assert/strict";
import { count, combine, sourceOutcome, verifySum } from "./data";

test("P3 acceptance refuses incomplete, duplicate or unrecognised counts", () => {
  const a = [
    { status: "passed" },
    { status: "failed" },
    { status: "environment" },
    { status: "blocked" },
  ];
  assert.deepEqual(count(a).passed, 1);
  assert.equal(count(a).total, 4);
  assert.throws(() => count([{ status: "okay" }]));
  const ledger = { first: count(a), platform: count([]), cross: count([]) };
  assert.equal(verifySum(ledger, 4).failed, 1);
  assert.throws(() => verifySum(ledger, 5));
  assert.throws(() =>
    verifySum({ ...ledger, first: { ...ledger.first, passed: 9 } }, 4),
  );
});
test("no proof is a gap, a locator drill cannot cure a failed independent business check", () => {
  assert.equal(combine([]), "gap");
  assert.equal(combine(["passed", "failed"]), "failed");
  assert.equal(combine(["passed", "insufficient"]), "insufficient");
  assert.equal(combine(["script", "passed"]), "insufficient");
  assert.equal(combine(["passed", "passed"]), "passed");
  assert.equal(sourceOutcome([{ status: "pass" }], 2), "insufficient");
  assert.equal(
    sourceOutcome([{ status: "pass" }, { status: "fail" }], 2),
    "failed",
  );
  assert.equal(
    sourceOutcome([{ status: "script" }, { status: "pass" }], 2),
    "insufficient",
  );
  assert.throws(() => sourceOutcome([{ status: "success" }], 1));
});

import {
  validateSelection,
  validateQueryFailure,
  controls,
  identifyControl,
} from "../controls/contract";
test("UI controls cannot select a real backend, a different release or an exploration contract", () => {
  const request = {
    backend: "fixture",
    case: "P3-S070",
    version: "0.1.9-beta.1",
  };
  assert.equal(identifyControl("ui", request, false)?.id, request.case);
  assert.equal(
    identifyControl("ui", { ...request, case: "PKG-271" }, false),
    undefined,
  );
  for (const change of [
    { backend: "real" },
    { version: "0.1.8" },
    { module: "sdk" },
    { case: "P3-S098" },
  ])
    assert.throws(() =>
      identifyControl("ui", { ...request, ...change }, false),
    );
  assert.throws(() => identifyControl("host", request, false));
  assert.throws(() => identifyControl("ui", request, true));
  assert.equal(Object.keys(controls).length, 10);
});
test("venv UI proof requires both a visible diagnosis and the exact selected versions", () => {
  const msg = "Command failed: Failed to get toolchains: P3_QUERY_TOOLCHAIN";
  validateQueryFailure("S070", msg, "");
  assert.throws(() =>
    validateQueryFailure(
      "S070",
      "No toolchains are available",
      "P3_QUERY_TOOLCHAIN",
    ),
  );
  assert.throws(() => validateQueryFailure("S070", "Error", ""));
  assert.throws(() =>
    validateQueryFailure("S070", "Something", "P3_QUERY_TOOLCHAIN"),
  );
  validateQueryFailure(
    "S069",
    "Failed to create venv",
    "Ruyi failed to list virtual environment profiles: P3_QUERY_PROFILE",
  );
  assert.throws(() =>
    validateQueryFailure("S069", "Failed to create venv", "P3_QUERY_PROFILE"),
  );
  const req = [
    "venv",
    "--toolchain",
    "gnu(==1.0.0)",
    "--toolchain",
    "llvm(==7.0.0)",
    "generic",
    "./p3-venv",
  ];
  validateSelection(req);
  assert.throws(() =>
    validateSelection([...req, "--toolchain", "gnu(==2.0.0)"]),
  );
  assert.throws(() => validateSelection(req.slice(2)));
});

import { visibleVersion } from "../controls/contract";
test("S064 parses adjacent visible fields and never drops a package or version", () => {
  for (const text of [
    "gnuv2.0.0 Legacy • Installed",
    "gnu v2.0.0",
    "gnu\nv2.0.0",
  ])
    assert.equal(visibleVersion(text), "gnu@2.0.0");
  for (const text of [
    "gnu v1",
    "gnu+ v2.0.0",
    "gnu preview v2.0.0",
    "xxxgnuv1.0.0",
    "gnu v2.0.0.1",
  ])
    assert.throws(() => visibleVersion(text));
});

import { feedback } from "./expand";
test("the backlog never executes unreviewed actions or silently discards untested cases", () => {
  const rows = [
    {
      id: "S043",
      why: "异常路径需要独立验证",
      proof: "保留输入输出与异常记录",
    },
    { id: "S044", why: "受控响应顺序复验", proof: "核验旧响应不能污染状态" },
  ];
  const data = {
    backlog: rows,
    samples: [
      {
        category: "board-util",
        oldName: "old-radio",
        newName: "riscv-probe",
        miss: "zz-unknown",
        match: "radio",
      },
      {
        category: "toolchain",
        oldName: "gcc-core",
        newName: "clang-a",
        miss: "x-unseen",
        match: "gcc",
      },
    ],
  };
  assert.equal(feedback(data, ["S043", "S044"]).samples.length, 2);
  for (const change of [
    { backlog: [rows[0], rows[0]] },
    { backlog: [rows[0]] },
    { executable: true },
    { samples: data.samples.slice(0, 1) },
  ])
    assert.throws(() => feedback({ ...data, ...change }, ["S043", "S044"]));
  for (const change of [
    { miss: "gcc" },
    { match: "no" },
    { newName: "clang-radio" },
    { category: "source" },
    { newName: "../file" },
    { newName: "$HOME" },
    { match: "board" },
    { miss: "board" },
  ])
    assert.throws(() =>
      feedback(
        {
          ...data,
          samples: [{ ...data.samples[0], ...change }, data.samples[1]],
        },
        ["S043", "S044"],
      ),
    );
});

import { judgeIndex } from "../controls/contract";
test("S043 distinguishes a failed refresh from a successful empty search and checks recovery", () => {
  const opts = { backend: "fixture", case: "P3-S043", version: "0.1.9-beta.1" };
  assert.equal(identifyControl("ui", opts, false)?.id, opts.case);
  assert.throws(() =>
    identifyControl("ui", { ...opts, backend: "real" }, false),
  );
  const good = {
    empty: "Searching 'Forge': No results found.",
    failed: "Failed to load packages.",
    recovered: "Searching 'Forge'",
    rows: ["toolchain", "raven-forge-17"],
  };
  judgeIndex(good);
  for (const change of [
    { empty: good.failed },
    { failed: good.empty },
    { recovered: good.failed },
    { rows: ["toolchain"] },
    { rows: ["unrelated", "raven-forge-17"] },
  ])
    assert.throws(() => judgeIndex({ ...good, ...change }));
});
