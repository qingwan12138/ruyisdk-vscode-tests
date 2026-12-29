import { createHash } from "node:crypto";
import { label, type Report } from "./coverage";
import { type portable } from "./ledger";
import { controls, style } from "./board-style";
type Review = ReturnType<typeof portable>;
const esc = (v: unknown) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
function run(id: string) {
  if (!/^[1-9]\d{7,15}$/.test(id)) throw Error("非法批次");
  return (
    '<a target="_blank" rel="noopener noreferrer" href="https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/' +
    id +
    '">' +
    id +
    " ↗</a>"
  );
}
function badge(s: string) {
  const cls =
    s === "failed" || s === "with-failure"
      ? "bad"
      : s === "passed" || s === "pass-only"
        ? "good"
        : "wait";
  return '<span class="badge ' + cls + '">' + esc(label(s)) + "</span>";
}
function opts(id: string, title: string, rows: string[][]) {
  return (
    "<label>" +
    title +
    '<select id="' +
    id +
    '"><option value="">全部</option>' +
    rows
      .map(
        (x) => '<option value="' + esc(x[0]) + '">' + esc(x[1]) + "</option>",
      )
      .join("") +
    "</select></label>"
  );
}
function item(r: Report["rows"][number]) {
  const link = (v: string, t: string) =>
    /^(?:https:\/\/github\.com\/(?:ruyisdk|qingwan12138)\/[\w./#-]+|docs\/[\w./-]+)$/.test(
      v,
    ) && !v.includes("..")
      ? '<a href="' +
        esc(v.startsWith("docs/") ? "../../../" + v : v) +
        '">' +
        esc(t) +
        "</a>"
      : esc(t);
  const related = r.related.flatMap((x) => [
    x.id,
    ...x.issues.map((n) => "#" + n),
    ...x.modules,
    ...x.cases,
  ]);
  const output = [
    r.failures ? "failed" : "no-failure",
    r.pending ? "pending" : "",
    r.last === "failed" ? "latest" : "",
    r.related.length ? "related" : "",
  ];
  const history = r.first
    ? "补测首轮 " + label(r.first) + "，各变体末轮合并为" + label(r.last!)
    : "原验收" + label(r.original!);
  const main = r.last ? label(r.last) : label(r.original!);
  return (
    '<details class="record" id="' +
    r.id +
    '" data-related="' +
    esc(related.join(" ").toLowerCase()) +
    '" data-group="' +
    r.group +
    '" data-scope="' +
    r.scope +
    '" data-risk="' +
    r.risk +
    '" data-result="' +
    output.join(" ") +
    '">' +
    "<summary><code>" +
    r.id +
    '</code><span class="title">' +
    esc(r.title) +
    '</span><small class="risk">' +
    r.risk +
    '风险</small><small class="phase">' +
    r.group +
    '</small><span class="scope badge ' +
    (r.scope === "complete" ? "good" : "wait") +
    '">' +
    (r.scope === "complete" ? "完整判定" : "部分判定") +
    '</span><small class="history">' +
    esc(main) +
    "</small></summary>" +
    '<div class="inside"><p><strong>原定预期</strong>　' +
    esc(r.expected) +
    "</p><p><strong>已观察</strong>　" +
    esc(r.observed) +
    "</p><p><strong>适用范围</strong>　" +
    esc(r.limit) +
    "</p><p><strong>记录口径</strong>　" +
    esc(history) +
    "。额外复验单独保留。</p>" +
    '<div class="scroll"><table><thead><tr><th>范围</th><th>测试层</th><th>原始状态</th><th>运行</th><th>记录</th></tr></thead><tbody>' +
    r.trials
      .map(
        (t) =>
          "<tr><td>" +
          esc(t.name) +
          "</td><td>" +
          esc(label(t.layer)) +
          "</td><td>" +
          badge(t.status) +
          "</td><td>" +
          run(t.run) +
          "</td><td>" +
          esc(t.note ?? "—") +
          "</td></tr>",
      )
      .join("") +
    "</tbody></table></div>" +
    (r.related.length
      ? "<h3>经验库关联</h3><ul>" +
        r.related
          .map(
            (m) =>
              "<li>" +
              link(m.reference, m.id) +
              "　" +
              esc(m.summary) +
              " " +
              esc(m.scope) +
              "<br><small>复核方法　" +
              esc(m.verify) +
              "</small></li>",
          )
          .join("") +
        "</ul>"
      : "") +
    '<a href="#' +
    r.id +
    '">定位本项</a></div></details>'
  );
}
const sri = (s: string) => createHash("sha256").update(s).digest("base64");
export function board(report: Report, review: Review) {
  const { counts: c, rows, first, last, byRisk } = report,
    { event, vision, data, memory } = review;
  const hours = vision.cost;
  const cards = [
    [rows.length, "82", "已取得相关判定", "原有 57 项 · 新增 25 项"],
    [c.complete, c.total, "原场景完整判定", c.partial + " 项部分判定 · 含失败"],
    [
      last.pass,
      25,
      "补测核心末轮通过",
      first.pass + " 项首轮通过 · " + last.incomplete + " 项末轮缺判定",
    ],
    [last.fail, 25, "补测核心末轮失败", "逐项复核 · 不等同缺陷数"],
  ];
  const filters =
    opts("group", "来源", [
      ["原验收", "原验收 57 项"],
      ["补测", "补测 25 项"],
    ]) +
    opts(
      "risk",
      "风险",
      ["高", "中", "低"].map((x) => [x, x + "风险"]),
    ) +
    opts("scope", "覆盖", [
      ["complete", "完整判定"],
      ["partial", "部分判定"],
    ]) +
    opts("result", "复核", [
      ["latest", "补测末轮失败"],
      ["failed", "含失败记录"],
      ["pending", "含异常或未执行"],
      ["no-failure", "未见断言失败"],
      ["related", "含经验库关联"],
    ]);
  const normalized = controls.replaceAll("\r\n", "\n");
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'sha256-' +
    sri(normalized) +
    "'; style-src 'sha256-" +
    sri(style) +
    "'; base-uri 'none'; form-action 'none'\"><title>RuyiSDK · P3 场景验收</title><style>" +
    style +
    "</style></head><body>" +
    '<header><div class="top wrap"><strong>RuyiSDK　<span>/　VS Code 自动化测试</span></strong><nav class="nav"><a href="#cases">场景清单</a><a href="#more">专项取证</a><a href="README.md">验收报告</a><a href="ledger.json">原始判定</a></nav></div></header>' +
    '<main class="wrap"><div class="intro"><div class="flex"><h1>P3 场景验收</h1><span class="flag">0.1.8 → 0.1.9-beta.1</span></div><p>2026-12-29 · 多批次定向验证 · 新增 <a href="wizard/README.md">创建向导复核</a>。完整判定包含未满足预期的结果。</p></div>' +
    '<div class="tiles">' +
    cards
      .map(
        ([n, total, title, description], i) =>
          '<div class="card"><h3>' +
          title +
          '</h3><strong class="' +
          (i === 3 ? "red" : "") +
          '">' +
          n +
          " <b>/ " +
          total +
          "</b></strong><small>" +
          description +
          "</small></div>",
      )
      .join("") +
    "</div>" +
    '<section class="grid"><div><h3>完整判定 / 风险分组</h3>' +
    byRisk
      .map(
        (r) =>
          '<div class="bar"><span>' +
          r.risk +
          '风险</span><meter aria-label="' +
          r.risk +
          '风险覆盖" max="' +
          r.total +
          '" value="' +
          r.complete +
          '"></meter><strong>' +
          r.complete +
          " / " +
          r.total +
          "</strong></div>",
      )
      .join("") +
    "</div>" +
    '<div><h3>怎样读这组数字</h3><p class="rules">按场景编号去重。原验收统计是否出现过失败。补测仅汇总 25 个核心场景的必测变体，专项对照单列。</p><p class="note">首轮 ' +
    first.pass +
    " 通过、" +
    first.fail +
    " 失败、" +
    first.incomplete +
    " 缺判定。补测末轮仍失败的项目包括 " +
    rows
      .filter((r) => r.last === "failed")
      .map((r) => '<a href="#' + r.id + '">' + r.id + "</a>")
      .join("、") +
    "。</p></div></section>" +
    '<section id="cases"><div class="flex"><h2>场景与执行证据</h2><strong id="amount" aria-live="polite">' +
    rows.length +
    " / " +
    rows.length +
    ' 个场景</strong></div><form class="fields" id="filters"><label class="search">关键词<input id="search" type="search" placeholder="例如 S039、#307、虚拟环境" autocomplete="off"></label>' +
    filters +
    '<button id="clear" type="button">重置</button><button id="toggle" type="button">展开或收起</button></form>' +
    '<p id="empty" hidden>未找到匹配的场景，可重置筛选条件。</p>' +
    rows.map(item).join("\n") +
    "</section>" +
    '<section id="more"><h2>专项取证</h2><p>以下检查和观察单列，不增加 82 个场景的分母。</p><div class="pills"><a href="wizard/README.md">向导与录屏</a><a href="duration/README.md">长下载与取消</a><a href="article/README.md">教程页菜单</a><a href="edge/README.md">窄窗口对照</a><a href="update/README.md">推迟更新</a><a href="diagnostics/S043.md">索引异常草稿</a><a href="venv-review.md">多根工作区</a><a href="s079/README.md">外部删除后状态栏</a><a href="../reach/verified.md">三项独立复验</a><a href="../original.md">#312 与 #313</a></div>' +
    '<details class="extra"><summary>真实 CLI 与隔离宿主实验 · ' +
    data.lab.length +
    ' 批</summary><div class="scroll"><table><thead><tr><th>实验</th><th>状态</th><th>范围</th><th>证据</th></tr></thead><tbody>' +
    data.lab
      .flatMap((x) =>
        x.rows.map(
          (t) =>
            "<tr><td>" +
            esc(t.id) +
            "</td><td>" +
            badge(t.status) +
            "</td><td>" +
            esc(t.detail) +
            "</td><td>" +
            run(x.run) +
            "</td></tr>",
        ),
      )
      .join("") +
    report.separate
      .map(
        (x) =>
          "<tr><td>" +
          esc(x.id) +
          "</td><td>" +
          badge(x.status) +
          '</td><td>跨模块连续使用，见 <a href="continuity.md">验收定义</a></td><td>' +
          run(x.run) +
          "</td></tr>",
      )
      .join("") +
    "</tbody></table></div></details>" +
    '<details class="extra"><summary>事件选择与经验库 · ' +
    memory.length +
    " 条记录</summary><p>扫描 " +
    event.events +
    " 个事件，" +
    event.matched +
    " 个匹配联合规则，执行 " +
    event.keys.length +
    " 项。" +
    run(event.run) +
    '　<a href="experience.json">查看经验库</a></p></details>' +
    '<details class="extra"><summary>视觉辅助识别 · 隔离 Webview</summary><p>模型调用 ' +
    hours.calls +
    " 次，输入 " +
    hours.inputTokens +
    "、输出 " +
    hours.outputTokens +
    ' 个 token，计费金额未知。<a href="../vision/README.md">查看对照条件</a></p><ul>' +
    vision.rows
      .map(
        (t) =>
          "<li>" +
          esc(t.id + "　" + t.summary + "。" + t.first + "。" + t.recheck) +
          "</li>",
      )
      .join("") +
    "</ul></details></section></main>" +
    '<footer class="wrap">开发分支 codex/beta1-issues · 本地只读快照 · 展开场景可查看首次判定和复验记录。</footer><script>' +
    normalized +
    "</script></body></html>\n"
  );
}
