import test from "node:test";
import assert from "node:assert/strict";
import {
  expectBuild,
  expectShell,
  type BuildResult,
  type ProbeResult,
} from "./build-judge";

const base: BuildResult = {
  name: "S023-direct",
  protected: false,
  notice: "✓ Build succeeded (S023-direct)",
  log: "Build succeeded",
  expected: ["-c", "项目/示例 *.c", "-o", "目标 文件.o"],
  invocation: {
    args: ["-c", "项目/示例 *.c", "-o", "目标 文件.o"],
    compiler: "/ws/构建 环境/bin/riscv64-unknown-elf-gcc",
    target: "riscv64-unknown-elf",
    activate: "/ws/构建 环境/bin/ruyi-activate",
  },
  compiler: "/ws/构建 环境/bin/riscv64-unknown-elf-gcc",
  activate: "/ws/构建 环境/bin/ruyi-activate",
  object: { bytes: 234, machine: 243, digest: "b".repeat(64) },
};

test("S023 requires verbatim arguments, active Ruyi executable and RISC-V ELF", () => {
  expectBuild(base);
  for (const diff of [
    { invocation: undefined },
    {
      invocation: {
        ...base.invocation!,
        args: ["-c", "项目/示例", "*.c", "-o", "目标 文件.o"],
      },
    },
    {
      invocation: {
        ...base.invocation!,
        args: ["-c", "项目/示例 expanded.c", "-o", "目标 文件.o"],
      },
    },
    { invocation: { ...base.invocation!, compiler: "/usr/bin/gcc" } },
    {
      invocation: {
        ...base.invocation!,
        activate: "/ws/other/bin/ruyi-activate",
      },
    },
    { invocation: { ...base.invocation!, target: "x86_64-linux-gnu" } },
    { object: undefined },
    { object: { ...base.object!, machine: 62 } },
    { notice: "Build failed" },
  ])
    assert.throws(() => expectBuild({ ...base, ...diff }));
});
test("S025 refuses a system toolchain fallback or stale output even after a failure notice", () => {
  const failed = {
    ...base,
    protected: true,
    notice: "Build failed at step 'S023-direct' (exit code 1). See details.",
    log: "/ws/构建 环境/bin/ruyi-activate: Permission denied",
    object: undefined,
    invocation: undefined,
  };
  expectBuild(failed);
  for (const diff of [
    { object: base.object },
    { invocation: base.invocation },
    { notice: base.notice },
    { log: "Build failed" },
  ])
    assert.throws(() => expectBuild({ ...failed, ...diff }));
});
const probe: ProbeResult = {
  probe: { status: null, error: "EACCES" },
  started: ["sh"],
  progress: [1, 0],
  logs: ["Build succeeded"],
  result: ["✓ Build succeeded (S024)"],
  produced: true,
};
test("S024 refuses a failed bash probe, broken recovery and progress left running", () => {
  expectShell(probe, "denied");
  expectShell({ ...probe, probe: { status: 42 } }, "nonzero");
  expectShell(
    { ...probe, started: ["bash"], probe: { status: 0 } },
    "restored",
  );
  expectShell(
    {
      ...probe,
      produced: false,
      result: [
        "Build failed: could not start 'printf'. Is it installed and on PATH?",
      ],
    },
    "missing",
  );
  for (const diff of [
    { started: ["bash"] },
    { started: ["sh", "sh"] },
    { progress: [1] },
    { produced: false },
    { result: ["Build succeeded", "Build failed"] },
  ]) {
    assert.throws(() => expectShell({ ...probe, ...diff }, "denied"));
  }
  assert.throws(() =>
    expectShell(
      { ...probe, probe: { status: 42 }, started: ["bash"] },
      "nonzero",
    ),
  );
  assert.throws(() => expectShell(probe, "missing"));
});
