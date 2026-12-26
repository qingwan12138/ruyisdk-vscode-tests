import fs from "node:fs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readJson } from "../planner/input";
import { contract, subjects, type subject } from "./contract";
import { originalChecks } from "./original-contract";
import { originalHost, preview, beta } from "../explore/protocol";

type Metadata = {
  id: string;
  run: string;
  commit: string;
  version: string;
  ruyi: string;
};
const states = new Map([
  ["passed", "通过"],
  ["failed", "断言失败"],
  ["blocked", "阻塞"],
  ["script", "脚本错误"],
  ["environment", "环境异常"],
  ["not-run", "未执行"],
  ["skipped", "跳过"],
  ["known-limit", "已知限制"],
]);
const count = (n: unknown) =>
  Number.isSafeInteger(n) && Number(n) >= 0 ? String(n) : "未取证";
const yes = (value: unknown) =>
  value === true ? "是" : value === false ? "否" : "未取证";

// Artifacts can contain URLs, file paths, terminal output and exception strings.
// Only opt-in, typed observations may appear in the public Actions summary.
export function summary(meta: Metadata, raw?: any) {
  const id = meta.id as subject | keyof typeof originalChecks;
  const original = id === "I312" || id === "I313";
  assert.ok(original || subjects.includes(id));
  assert.match(meta.run, /^[1-9]\d{7,15}$/);
  assert.match(meta.commit, /^[0-9a-f]{40}$/);
  assert.ok(
    meta.version === "0.1.9-beta.1" ||
      (id === "S038" && meta.version === "0.1.8"),
  );
  if (original) assert.equal(meta.version, beta);
  assert.equal(
    meta.ruyi,
    original ? preview : id === "S061" ? "0.54.0" : "0.55.0",
  );
  const lines = [
    "## " + id + " · 真实界面定向复验",
    "",
    original ? originalChecks[id].checks : contract[id].checks,
    "",
    "目标 VSIX " +
      meta.version +
      " · Ruyi " +
      meta.ruyi +
      (original ? " · VS Code " + originalHost : "") +
      (id === "S061" ? " 与 0.55.0" : "") +
      " · 提交 " +
      meta.commit.slice(0, 9),
    "",
  ];
  if (!raw)
    return lines.concat("缺少本次原始报告，业务结果未判定。", "").join("\n");
  assert.deepEqual(
    [
      raw.run,
      raw.revision,
      raw.mode,
      raw.backend,
      raw.cases.length,
      raw.cases[0].id,
    ],
    [
      meta.run,
      meta.commit,
      "ui",
      "real",
      1,
      original ? "P3-ISSUE-" + id.slice(1) : "P3-VERIFY-" + id,
    ],
  );
  if (original && raw.vscode != null) assert.equal(raw.vscode, originalHost);
  if (raw.version != null) assert.equal(raw.version, meta.version);
  if (raw.ruyi?.version != null) assert.equal(raw.ruyi.version, meta.ruyi);
  const c = raw.cases[0],
    a = c.actual ?? {};
  const label = states.get(c.status);
  assert.ok(label);
  lines.push("**本批状态 · " + label + "**", "", "|观察项|记录|", "|---|---|");
  if (original) {
    lines.push("|操作前传输字节|" + count(a.activeTransfer?.bytes) + "|");
    if (id === "I312")
      lines.push(
        "|取消后显示安装失败|" +
          yes(
            typeof a.cancelNotice === "string"
              ? a.cancelNotice.startsWith("Failed to install package")
              : undefined,
          ) +
          "|",
        "|详情明确显示取消|" +
          yes(
            typeof a.details === "string"
              ? a.details.includes("Command cancelled")
              : undefined,
          ) +
          "|",
      );
    else
      lines.push(
        "|通知仍在进行|" + yes(a.stillRunning) + "|",
        "|版本行忙碌或安装已禁用|" + yes(a.busy) + "|",
      );
    lines.push(
      "|最终 CLI 已安装|" + yes(a.afterRefreshCli?.installed) + "|",
      "|最终版本行已安装|" + yes(a.afterRefresh?.installed) + "|",
    );
  }
  if (id === "S035")
    lines.push(
      "|取消后安装入口调用（含启动器）|" + count(a.lateLaunch) + "|",
      "|重试前官方二进制启动|" + count(a.binaryBeforeRetry) + "|",
      "|取消后已安装|" + yes(a.afterCancel?.installed) + "|",
      "|独立重试成功|" + yes(a.retry) + "|",
    );
  if (id === "S038")
    lines.push(
      "|进程时序|" +
        (a.unpaused === true
          ? "自然下载"
          : a.unpaused === false
            ? "暂停首个进程"
            : "未取证") +
        "|",
      "|安装中状态可见|" + yes(a.busy) + "|",
      "|仍可再次安装|" + yes(a.repeatAvailable) + "|",
      "|安装启动请求|" + count(a.starts) + "|",
      "|刷新后 CLI 与侧栏共同确认已安装|" + yes(a.finish) + "|",
    );
  if (id === "S061")
    lines.push(
      "|基线 → 新检查 → 迟到检查 → 再次扫描|" +
        ["initial", "newer", "late", "final"]
          .map((k) =>
            a[k]?.offer === true
              ? "有"
              : a[k]?.offer === false
                ? "无"
                : "未取证",
          )
          .join(" → ") +
        "|",
    );
  lines.push(
    "",
    "原始证据见附件 `p3-verify-" +
      id +
      "`。此处仅展示本次测量，独立复现与版本对照另行核验。",
    "",
  );
  return lines.join("\n");
}
if (require.main === module) {
  const env = process.env;
  const dirs = fs.existsSync("reports")
    ? fs
        .readdirSync("reports")
        .filter(
          (d) =>
            /^p1-ui-[A-Za-z0-9_-]+$/.test(d) &&
            fs.existsSync(join("reports", d, "report.json")),
        )
    : [];
  assert.ok(dirs.length <= 1, "存在多份结果，不在摘要混合展示");
  const raw =
    dirs.length === 1
      ? readJson(join("reports", dirs[0], "report.json"))
      : undefined;
  const md = summary(
    {
      id: env.CASE!,
      version: env.VERSION!,
      ruyi: env.RUYI!,
      run: env.GITHUB_RUN_ID!,
      commit: env.GITHUB_SHA!,
    },
    raw,
  );
  fs.appendFileSync(env.GITHUB_STEP_SUMMARY!, md);
}
