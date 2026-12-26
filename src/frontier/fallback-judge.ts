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
