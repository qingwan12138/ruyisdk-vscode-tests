import { test } from "node:test";
import assert from "node:assert/strict";
import { wizardLayout } from "../accept/evidence";
import { checkCalls, checkPickerSteps } from "./review";

test("new grouped and bilingual focused runs cannot replace or inflate the original ten controls", () => {
  assert.equal(wizardLayout(false).keys.length, 10);
  assert.deepEqual(wizardLayout(true).keys, ["S043"]);
  const grouped = wizardLayout(false, "grouped");
  assert.equal(grouped.keys.length, 12);
  assert.ok(grouped.keys.includes("S066-zh"));
  assert.ok(grouped.groups.includes("p3-controls-zh"));
  assert.deepEqual(wizardLayout(false, ["S065-zh", "S065"]).keys, [
    "S065",
    "S065-zh",
  ]);
  for (const focus of [
    [],
    ["S065", "S065"],
    ["S043"],
    ["S073-zh"],
    ["constructor"],
  ])
    assert.throws(() => wizardLayout(false, focus));
  assert.throws(() => wizardLayout(true, "grouped"));
});

test("S067 cannot lose LLVM under search, retain two GNU versions, or submit a different request", () => {
  const names = [
    "gnuv1.0.0 Legacy • Installed",
    "gnuv2.0.0 Legacy • Installed",
    "llvmv7.0.0 Legacy • Installed",
  ];
  const steps = [[], [0], [0, 2], [1, 2], [1], [0], [0, 2]].map(
    (checked: number[], at) => ({
      at,
      stage: String(at),
      image: "",
      data: names
        .slice(0, [4, 5].includes(at) ? 2 : 3)
        .map((name, i) => ({ name, checked: checked.includes(i) })),
    }),
  );
  const args = [
    "venv",
    "--toolchain",
    "gnu(==1.0.0)",
    "--toolchain",
    "llvm(==7.0.0)",
    "--without-sysroot",
    "generic",
    "./p3-venv",
  ];
  const request = { args, at: 7, code: 0, kind: "S067", reply: "" };
  assert.deepEqual(checkPickerSteps(steps, [request]).picks[6], [
    "gnu@1.0.0",
    "llvm@7.0.0",
  ]);
  for (const [i, k] of [
    [1, 0],
    [2, 2],
    [3, 0],
    [4, 1],
    [5, 0],
    [6, 2],
  ]) {
    const copy = structuredClone(steps);
    copy[i].data[k].checked = !copy[i].data[k].checked;
    assert.throws(() => checkPickerSteps(copy, [request]));
  }
  for (const bad of [
    { at: 5 },
    { code: 1 },
    { kind: "retry-create" },
    { args: args.map((arg) => arg.replace("1.0.0", "2.0.0")) },
    { args: [...args, "--toolchain=gnu(==2.0.0)"] },
  ])
    assert.throws(() => checkPickerSteps(steps, [{ ...request, ...bad }]));
  assert.throws(() => checkPickerSteps(steps, [request, request]));
});

test("CLI log must match each query and submission in order, including identical requests", () => {
  const profile = ["entity", "profile-v1"],
    tools = ["list", "--category-is", "toolchain"],
    create = ["venv", "./p3-first"];
  const calls = [profile, tools, create, profile, tools];
  const trace = calls.map((args) => ({
    args,
    at: 1,
    code: 0,
    kind: "S073",
    reply: "",
  }));
  checkCalls([["--version"], ...calls], trace);
  for (const bad of [
    calls.slice(1),
    [...calls, create],
    [...calls, ["install", "gnu"]],
    [...calls].reverse(),
  ])
    assert.throws(() => checkCalls(bad, trace));
});
