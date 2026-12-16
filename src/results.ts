import fs from "node:fs";
import { join } from "node:path";
export class Blocked extends Error {}
export function category(e: unknown) {
  if (e instanceof Blocked) return "blocked";
  if (
    e instanceof Error &&
    /TimeoutError|SessionNotCreated|NoSuchWindow|ECONN|ENOENT|ETIMEDOUT/.test(
      e.name + " " + e.message,
    )
  )
    return "environment";
  return "script";
}
export function finish(report: any, out: string) {
  const keys = [
    "known-limit",
    "passed",
    "failed",
    "script",
    "environment",
    "blocked",
    "not-run",
    "skipped",
  ];
  report.counts = Object.fromEntries(
    keys.map((s) => [
      s,
      report.cases.filter((c: any) => c.status === s).length,
    ]),
  );
  const dump = JSON.stringify(report, null, 2);
  fs.writeFileSync(join(out, "report.json"), dump);
  const lines = [
    "# RuyiSDK " +
      (report.version ?? "未解析") +
      " · " +
      report.mode +
      " · 第 " +
      (report.attempt ?? 1) +
      " 次",
    "",
    report.platform + " · " + report.backend + " · " + report.source,
    "",
    "通过 " +
      report.counts.passed +
      "，已知限制 " +
      report.counts["known-limit"] +
      "，产品断言失败 " +
      report.counts.failed +
      "，脚本异常 " +
      report.counts.script +
      "，环境异常 " +
      report.counts.environment +
      "，阻塞 " +
      report.counts.blocked +
      "，未执行 " +
      report.counts["not-run"] +
      "，跳过 " +
      report.counts.skipped,
    "",
    report.error ?? "",
  ];
  for (const c of report.cases)
    lines.push(
      "",
      "## " + c.id + " · " + c.status,
      "",
      ...(c.issue
        ? [
            "[上游 #231](" +
              c.issue +
              ") · Windows 历史升级对照，已知限制不计入通过",
          ]
        : []),
      "操作　" + c.steps,
      "",
      "预期　" + c.expected,
      "",
      "实际　" + JSON.stringify(c.actual ?? c.error ?? report.error),
      "",
      c.error ?? "",
      c.screenshot ? "[截图](" + c.screenshot + ")" : "",
    );
  fs.writeFileSync(
    join(out, "report.md"),
    [...lines, "", "[原始日志](raw.log)", "", "~~~json", dump, "~~~", ""].join(
      "\n",
    ),
  );
  console.log(
    "REPORT",
    out,
    report.cases.map((c: any) => [c.id, c.status]),
  );
}
