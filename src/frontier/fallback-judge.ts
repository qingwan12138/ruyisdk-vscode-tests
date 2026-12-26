import { need } from "../reach/judge";

type Shell = { exit: number | null; error?: string };
export type Observation = {
  stage: "nonzero" | "none" | "restored";
  bash: Shell;
  sh: Shell;
  command: string;
  exist: boolean;
  log: string;
  notice: string;
  file: string | null;
  done: boolean;
};
// A separate two-phase comparison. No requirement for the older extension
// to implement the new fallback strategy. Confirm the failing spawn first.
export function diagnostic(rows: Observation[], shell: "bash" | "sh") {
  need(
    rows.length === 2 && rows.map((r) => r.stage).join(",") === "none,restored",
    "缺少故障或恢复对照",
  );
  const [none, ok] = rows;
  need(
    [none.sh, none.bash].every(
      (s) => s.exit === null && s.error === "ENOENT",
    ) &&
      [ok.sh, ok.bash].every((s) => s.exit === 0 && !s.error) &&
      rows.every((r) => r.exist && r.command === "/usr/bin/printf") &&
      none.log.includes("spawn " + shell + " ENOENT"),
    "未证实可用命令、缺失的 Shell 及恢复对照",
  );
  const errors: string[] = [];
  if (
    !none.done ||
    none.file !== null ||
    none.log.includes("=== Build succeeded ===")
  )
    errors.push("没有 Shell 时错误完成构建或遗留进度");
  if (
    !none.notice.includes("Build failed") ||
    !(shell === "sh" ? /\bsh\b/ : /\bbash\b/).test(none.notice) ||
    none.notice.includes(none.command)
  )
    errors.push(
      "实际无法启动 " + shell + "，错误通知没有准确指出失败的可执行程序",
    );
  if (
    !ok.done ||
    ok.file !== "S024" ||
    ok.notice !== "✓ Build succeeded (S024-shell)" ||
    !ok.log.includes("=== Build succeeded ===")
  )
    errors.push("恢复原 PATH 后未通过成功对照");
  return errors;
}

export function evaluateShell(rows: Observation[]) {
  need(
    rows.length === 3 &&
      rows.map((r) => r.stage).join(",") === "nonzero,none,restored",
    "缺少三段独立证据",
  );
  const [bad, none, ok] = rows;
  const missing = (s: Shell) => s.exit === null && s.error === "ENOENT";
  need(
    bad.bash.exit !== null &&
      bad.bash.exit > 0 &&
      !bad.bash.error &&
      bad.sh.exit === 0 &&
      missing(none.bash) &&
      missing(none.sh) &&
      ok.bash.exit === 0 &&
      ok.sh.exit === 0,
    "未核对各阶段真正的 Shell 前提",
  );
  need(
    rows.every((r) => r.exist && r.command === "/usr/bin/printf"),
    "构建命令本身不可用",
  );
  const faults: string[] = [];
  for (const r of rows) {
    if (!r.done) faults.push(r.stage + " 构建进度未关闭");
    if (r.stage === "none") {
      if (r.file !== null || r.log.includes("=== Build succeeded ==="))
        faults.push("缺少 Shell 时仍成功或落盘");
      if (
        !r.log.includes("spawn sh ENOENT") ||
        !/\bsh\b/.test(r.notice) ||
        !r.notice.includes("Build failed") ||
        r.notice.includes(r.command)
      )
        faults.push(
          "实际无法启动 sh，用户可见通知没有准确指出失败的可执行程序",
        );
    } else if (
      r.notice !== "✓ Build succeeded (S024-shell)" ||
      !r.log.includes("=== Build succeeded ===") ||
      r.file !== "S024"
    ) {
      faults.push(
        r.stage === "nonzero"
          ? "探测退出非零后未使用可用的 sh 完成构建"
          : "恢复系统 Shell 后构建未正常完成",
      );
    }
  }
  return faults;
}
