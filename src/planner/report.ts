import type { planRelease } from "./run";
import type { Review } from "./review";
type Plan = Awaited<ReturnType<typeof planRelease>>["plan"];
const names = {
  candidate: "可能复用",
  partial: "部分复用",
  new: "目录未匹配",
  uncertain: "待确认",
};
const risk = { high: "高", medium: "中", low: "低" };
const layers = {
  ui: "真实界面",
  webview: "Webview",
  host: "扩展宿主",
  cli: "命令行",
  static: "静态",
  manual: "人工",
};
// Keep model text inert in Markdown, including HTML, images, tables and mentions.
const md = (s: string) =>
  s
    .replace(/[\r\n\t]+/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/@/g, "&#64;")
    .replace(/[\\|*_[\]#~!]/g, (x) => "\\" + x)
    .replace(/\x60/g, "&#96;");
export function markdown(p: Plan, r?: Review) {
  const out: string[] = [];
  const { baseline, version, cli, base, target, vsix } = p.release;
  const total = p.scenarios.length;
  const sum = (level: keyof typeof risk) =>
    p.scenarios.filter((s) => s.risk === level).length;
  const usage = (a: Plan | Review) =>
    a.usage
      ? "输入 " +
        a.usage.input_tokens +
        "，其中缓存 " +
        a.usage.cached_input_tokens +
        "，输出 " +
        a.usage.output_tokens +
        " Token"
      : "CLI 未报告用量";
  const ref = "https://github.com/ruyisdk/ruyisdk-vscode-extension";
  out.push(
    "# " + baseline + " → " + version + " 自主测试设计",
    "",
    "**待审核，未执行产品测试。** 首轮仅使用发行说明与文本差异。文件被引用不代表功能已经覆盖。",
    "",
    "- 目标环境以 Ruyi " + cli + " 为起点。其他环境是建议的对照条件。",
    "- [上游提交差异](" +
      ref +
      "/compare/" +
      base +
      "..." +
      target +
      ")，VSIX 摘要 " +
      vsix,
    "- 规划来源 " + md(p.provider) + "，" + usage(p) + "。",
    "- " +
      p.files.length +
      " 份文本差异，" +
      p.exceptions.length +
      " 份另列处置，" +
      p.omitted.length +
      " 份二进制未分析。",
    "- " +
      total +
      " 个场景，高风险 " +
      sum("high") +
      "、中风险 " +
      sum("medium") +
      "、低风险 " +
      sum("low") +
      "。",
    "",
  );
  if (r) {
    const stats = Object.entries(names)
      .map(
        ([key, name]) =>
          name + " " + r.matches.filter((x) => x.classification === key).length,
      )
      .join("、");
    out.push(
      "第二轮对照 " +
        r.catalogSize +
        " 条用例的目录描述，" +
        stats +
        "。" +
        usage(r) +
        "。目录匹配仅供查阅，仍需核对源码与实测证据。",
      "",
    );
  }
  out.push(
    "## 场景索引",
    "",
    "|编号|候选测试|风险|测试层与后端|来源|目录建议|",
    "|---|---|---|---|---|---|",
  );
  for (const s of p.scenarios) {
    const match = r?.matches.find((m) => m.id === s.id);
    out.push(
      "|[" +
        s.id +
        "](#" +
        s.id.toLowerCase() +
        ")|" +
        md(s.title) +
        "|" +
        risk[s.risk] +
        "|" +
        layers[s.layer] +
        " · " +
        s.backend +
        "|" +
        s.sources.join("、") +
        "|" +
        (match ? names[match.classification] : "未对照") +
        "|",
    );
  }
  out.push("", "## 测试设计", "");
  for (const s of p.scenarios) {
    const match = r?.matches.find((m) => m.id === s.id);
    out.push(
      "### " + s.id,
      "",
      "**" + md(s.title) + "**",
      "",
      "- 前提　" + md(s.preconditions),
      "- 步骤　" +
        s.steps.map((t, i) => String(i + 1) + ". " + md(t)).join(" → "),
      "- 预期　" + md(s.expected),
      "- 依据　" + md(s.basis),
      "- 需采集　" + s.evidence.map(md).join("、"),
    );
    if (s.limitations) out.push("- 限制　" + md(s.limitations));
    if (match) {
      out.push(
        "- 目录对照　" +
          names[match.classification] +
          " " +
          match.caseIds.join("、") +
          "　" +
          md(match.reason),
        "- 待核实　" + md(match.gap),
      );
    }
    out.push("");
  }
  out.push(
    "## 变更索引",
    "",
    "|编号|文件|关联场景或未设计理由|",
    "|---|---|---|",
  );
  for (const f of [...p.files, ...p.omitted]) {
    const linked = p.scenarios
      .filter((s) => s.sources.includes(f.id))
      .map((s) => s.id);
    const why = p.exceptions.find((x) => x.source === f.id)?.reason;
    out.push(
      "|" +
        f.id +
        "|" +
        md(f.path) +
        "|" +
        (linked.join("、") || md(why ?? "二进制未分析")) +
        "|",
    );
  }
  return out.join("\n") + "\n";
}
