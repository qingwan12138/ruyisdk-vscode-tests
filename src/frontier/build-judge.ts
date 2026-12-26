import assert from "node:assert/strict";

export type BuildResult = {
  name: string;
  protected: boolean;
  notice: string;
  log: string;
  expected: string[];
  invocation?: {
    args: string[];
    compiler: string;
    target: string;
    activate: string;
  };
  compiler: string;
  activate: string;
  object?: { bytes: number; machine: number; digest: string };
};

export function expectBuild(r: BuildResult) {
  if (r.protected) {
    assert.match(
      r.notice,
      /^Build failed at step /,
      "不可读的激活脚本不应产生成功通知",
    );
    assert.ok(r.notice.includes("'" + r.name + "'"), "错误来自其他步骤");
    assert.equal(r.invocation, undefined, "激活失败时调用了构建工具");
    assert.equal(r.object, undefined, "激活失败时仍生成了目标文件");
    assert.match(
      r.log,
      /ruyi-activate.*(?:Permission denied|cannot open)/i,
      "构建输出缺少激活文件错误原因",
    );
    return;
  }
  assert.equal(
    r.notice,
    "✓ Build succeeded (" + r.name + ")",
    "激活并构建未成功，请核对构建输出与 Shell 探测",
  );
  assert.ok(r.invocation, "未记录编译器调用");
  assert.deepEqual(
    r.invocation.args,
    r.expected,
    "直接构建中的参数边界、空格或通配符发生变化",
  );
  assert.equal(
    r.invocation.compiler,
    r.compiler,
    "构建工具不属于选定的虚拟环境",
  );
  assert.equal(r.invocation.activate, r.activate, "激活脚本与用户选择不符");
  assert.match(r.invocation.target, /^riscv(?:32|64)-/);
  assert.ok(r.object && r.object.bytes > 20, "未生成目标文件");
  assert.equal(r.object.machine, 243, "实际生成的不是 RISC-V ELF");
  assert.match(r.object.digest, /^[a-f0-9]{64}$/);
}

export type ShellCase = "nonzero" | "denied" | "missing" | "restored";
export type ProbeResult = {
  probe: { status: number | null; error?: string };
  started: string[];
  progress: number[];
  logs: string[];
  result: string[];
  produced: boolean;
};
export function expectShell(r: ProbeResult, kind: ShellCase) {
  assert.deepEqual(r.progress, [1, 0], "构建进度未完整开始并结束");
  if (kind === "nonzero") assert.deepEqual(r.probe, { status: 42 });
  else if (kind === "restored") assert.deepEqual(r.probe, { status: 0 });
  else assert.deepEqual(r.probe, { status: null, error: "EACCES" });
  assert.deepEqual(
    r.started,
    [kind === "restored" ? "bash" : "sh"],
    "仅应启动可用的命令解释器",
  );
  assert.equal(r.produced, kind !== "missing");
  if (kind === "missing") {
    assert.equal(r.result.length, 1);
    assert.match(r.result[0], /^Build failed: could not start /);
  } else assert.deepEqual(r.result, ["✓ Build succeeded (S024)"]);
}
