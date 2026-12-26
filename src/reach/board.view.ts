import { createHash } from "node:crypto";
import { contract, type subject } from "./contract";
import type { BoardData, Pictures, ReachRow } from "./board";
import { styles, interactions } from "./board.ui";
import { duplicatePairs } from "./report";

const names = { S035: "取消安装", S038: "重复安装", S061: "更新检查" };
const states = {
  passed: "通过",
  failed: "断言失败",
  blocked: "阻塞",
  "not-run": "未执行",
  script: "脚本错误",
  environment: "环境异常",
  "known-limit": "已知限制",
  skipped: "跳过",
};
const stages: Record<string, string> = {
  pendingVersion: "等待版本响应",
  cancel: "点击取消",
  observeStop: "取消后状态",
  retry: "同版本重试",
  observeRetry: "重试后状态",
  selectPackage: "选择软件包",
  observeBusy: "查看安装状态",
  repeatIfEnabled: "检查重复入口",
  observeFinish: "安装结束",
  refreshAndCheck: "刷新后状态",
  observeOld: "初始建议",
  openFirst: "打开检查 A",
  readNew: "B 先返回",
  readLate: "A 后返回",
  confirmLatest: "再次扫描",
};
function escape(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
const label = (r: ReachRow) => (r.version === "0.1.8" ? "旧版对照" : "测试版");
const key = (r: ReachRow) => r.run + "-" + r.id;
export const pictureKey = (r: ReachRow, name: string) => key(r) + "-" + name;
const jump = (r: ReachRow, caption: string) =>
  `<a class="jump" href="#r-${key(r)}" title="定位到 ${r.run}">${escape(caption)}</a>`;
const timing = (r: ReachRow) =>
  r.unpaused === true
    ? "自然下载"
    : r.late || r.exits || r.offers
      ? "受控时序"
      : "时序未核实";
const script = (r: ReachRow) => r.cause === "脚本错误" || r.status === "script";
const first = (r: ReachRow) => script(r) && r.commit.startsWith("ea9f23eac");
const decisive = (r: ReachRow) =>
  r.status === "passed" || r.status === "failed";

// Only describe comparisons actually admitted by report.findings. A single
// fresh run must never inherit a conclusion taken from the archived set.
type Pair = { beta: ReachRow; control: ReachRow; same: boolean };
function comparisons(rows: ReachRow[]): Pair[] {
  const installs = rows.filter((r) => r.id === "S038");
  return duplicatePairs(installs)
    .map((pair) => {
      const beta = installs.find((r) => r.run === pair.beta)!;
      const control = installs.find((r) => r.run === pair.control)!;
      return { beta, control, same: beta.commit === control.commit };
    })
    .sort(
      (a, b) =>
        Number(b.beta.unpaused) - Number(a.beta.unpaused) ||
        Number(b.same) - Number(a.same),
    );
}
function comparison({ beta, control, same }: Pair) {
  const commit = same ? "同提交 " + beta.commit.slice(0, 9) : "跨提交";
  const caption = (r: ReachRow) =>
    jump(r, label(r) + " " + r.exits!.length + " 进程");
  return `<div class="comparison">
    <div class="line"><b>${beta.unpaused ? "自然下载" : "暂停进程"} · ${commit}</b><small class="${beta.status}">${states[beta.status]}</small></div>
    <div class="row">${caption(control)}${caption(beta)}<small>测试版退出码 ${beta.exits!.map((e) => e.code).join("、")}</small></div>
  </div>`;
}
function risk(id: subject, data: BoardData, pairs: Pair[]) {
  const rows = data.rows.filter((r) => r.id === id);
  if (!rows.length) return "";
  const result = data.conclusions.find((c) => c.id === id);
  const proof = rows.filter((r) => result?.runs.includes(r.run));
  const needed = {
    S035: "需核对取消与重试之间官方二进制的启动记录。",
    S038: "需匹配同包、同版、同时序且预检一致的旧版对照。",
    S061: "需两个独立批次观察到相同的建议变化。",
  };
  let detail = "";
  if (result && id === "S038") {
    detail =
      pairs.map(comparison).join("") +
      (proof.some((r) => r.status === "blocked")
        ? "<small>终态未判定的自然下载保留阻塞。双进程失败本身不决定原始状态。</small>"
        : "");
  } else if (result && id === "S035") {
    const r = proof[0];
    const t = r.late!.find(
      (t) => r.real!.includes(t) && r.releaseAt! <= t && t < r.retryAt!,
    )!;
    const ms = Math.round((t - r.cancelAt!) * 1000);
    detail = `<div class="pair">${jump(r, "取消后约 " + ms + " 毫秒启动")}<span>${r.retry ? "重试成功" : "重试失败"}</span></div>
    <small>${r.afterCancel!.installed ? "已安装" : "未安装"} · ${r.afterCancel!.downloaded ? "已缓存" : "未缓存"}。进程启动不代表下载完成。</small>`;
  } else if (result && id === "S061") {
    detail = `<div class="steps">${["初始", "B 先返回", "A 后返回", "再扫描"].map((stage, i) => `<span><small>${stage}</small><b class="${i === 2 ? "stale" : ""}">${proof[0].offers![i] ? "有" : "无"}</b></span>`).join("")}</div>
    <div class="row">${proof.map((r, n) => jump(r, "独立复验 " + (n + 1))).join("")}</div>`;
  }
  const tag = result
    ? id === "S038"
      ? "新旧对照确认回归"
      : "受控时序已复现"
    : "证据不足以确认";
  return `<article>
    <div class="line"><h2><code>${id}</code> ${names[id]}</h2><span class="badge ${result ? "failed" : "blocked"}">${tag}</span></div>
    <p>${escape(result?.summary ?? needed[id])}</p>
    <div class="visual">${detail}</div>
    <div class="line bottom"><small>${rows.filter((r) => r.status === "failed").length} 断言失败 · ${rows.filter((r) => !decisive(r)).length} 未判定</small>
    <a href="#records" data-filter="${id}">查看 ${rows.length} 条记录 →</a></div>
  </article>`;
}
function observation(r: ReachRow) {
  if (first(r))
    return r.id === "S061"
      ? "首轮暂存文件名错误，未执行 UI 检查。"
      : "首轮脚本未识别真实索引中的版本后缀。";
  if (script(r) && r.id === "S061" && r.commit.startsWith("c1a037b51"))
    return "第二轮将版本与说明拼接读取，未能核对可见标题。";
  if (r.cause === "旧版缺少对照入口")
    return "旧版没有对应分类，无法作为成功对照。";
  if (r.exits) {
    const status =
      r.installed == null
        ? "刷新终态未判定"
        : r.installed
          ? "安装与刷新均确认"
          : "安装与刷新未同时确认";
    return [
      "安装中标识" + (r.busy ? "可见" : "缺失"),
      "重复入口" + (r.repeat ? "可用" : "不可用"),
      ...r.exits.map(
        (e) =>
          "PID " +
          e.child +
          " 退出码 " +
          e.code +
          (e.conflict ? "（目录冲突）" : ""),
      ),
      ...(r.collision
        ? [
            r.collision.checksumAttempt === 1
              ? "先发进程报告校验失败并提示删除，后发进程报告文件缺失"
              : "后发进程报告校验失败并提示删除，先发进程报告文件缺失",
          ]
        : []),
      status,
    ].join(" · ");
  }
  if (r.offers)
    return (
      "检查顺序为初始、B 先返回、A 后返回、重新扫描。各次扫描发现的安装数为 " +
      r.counts!.join("、") +
      "。仅改变本机可见安装集合。"
    );
  if (r.late)
    return (
      (r.direct ? "官方二进制直接执行" : "经启动器调用") +
      " · " +
      (r.afterCancel!.installed ? "已安装" : "未安装") +
      " · " +
      (r.afterCancel!.downloaded ? "已缓存" : "未缓存") +
      " · 通知 " +
      (r.notice || "无记录")
    );
  return "本条没有完整业务判定，需核查原始日志。";
}
function shots(r: ReachRow, p: Pictures) {
  const entries = Object.entries(r.files)
    .filter(([n]) => n.endsWith(".png"))
    .sort(
      ([a], [b]) =>
        Number(!a.startsWith(r.id)) - Number(!b.startsWith(r.id)) ||
        a.localeCompare(b),
    );
  return (
    entries
      .map(([name, hash]) => {
        const source = p.sources.get(pictureKey(r, name))!;
        const action = name.startsWith(r.id)
          ? name.split("-")[2].slice(0, -4)
          : "";
        const title = action ? (stages[action] ?? action) : "用例截图";
        const button = source === "归档已核对" || source === "本地哈希一致";
        return `<button type="button" ${button ? `data-picture="${hash}"` : source === "未收入归档" ? "disabled data-omitted" : "disabled"} data-caption="${r.id} · ${r.run} · ${name}" title="${name}">${title}<small>${source}</small></button>`;
      })
      .join("") || "<small>摘要中没有截图记录。</small>"
  );
}

function record(r: ReachRow, data: BoardData, p: Pictures, pairs: Pair[]) {
  const matches = pairs.filter((pair) => pair.beta === r || pair.control === r);
  const missing = Object.keys(r.files).filter((name) =>
    ["缺少图片", "图片校验失败"].includes(
      p.sources.get(pictureKey(r, name)) ?? "",
    ),
  ).length;
  const evidence = data.conclusions.some(
    (c) => c.id === r.id && c.runs.includes(r.run),
  );
  const group = [
    ...matches.map((pair) => (pair.same ? "same" : "cross")),
    missing ? "missing" : "",
    evidence ? "proof" : "",
    r.version === "0.1.8" ? "control" : "",
    script(r) ? "script" : "",
    first(r) ? "first" : "",
    !decisive(r) ? "pending" : "",
    r.unpaused === true ? "live" : r.exits || r.offers || r.late ? "held" : "",
  ].join(" ");
  const files = Object.entries(r.files);
  const hashes = [
    ["测试仓库提交", r.commit],
    ["插件 VSIX", r.sha256],
    ["Ruyi CLI", r.ruyiDigest],
    ...(r.additional ? [["补充 CLI", r.additional]] : []),
    ["预检索引行", r.indexRowsSha256],
    ["测试程序", r.program],
    ["观察器", r.observer],
    ...files,
  ];
  return `<details id="r-${key(r)}" class="record" data-id="${r.id}" data-state="${r.status}" data-group="${group}">
    <summary><code>${r.id}</code><span class="run">${r.run}</span><span class="version">${r.version}</span>
      <span class="badge ${r.status}">${states[r.status]}</span>
      <span class="reason">${first(r) ? "首轮 · " : ""}${escape(r.summary)}${missing ? ` <small class="blocked">缺图或校验失败 ${missing} 处</small>` : ""}</span>
      <small class="role">${r.version === "0.1.8" ? "旧版对照" : evidence ? "复验证据" : script(r) ? "脚本问题" : timing(r)}</small></summary>
    <div class="panel">
      <div class="line"><b>${names[r.id]} · ${label(r)} · ${timing(r)}</b><a href="${r.url}" target="_blank" rel="noopener noreferrer">Actions ${r.run} ↗</a></div>
      <p>原始状态 <code>${r.status}</code>　复核归因　${escape(r.cause)}${evidence ? "　·　用于场景结论" : ""}</p>
      ${matches
        .map((pair) => {
          const partner = pair.beta === r ? pair.control : pair.beta;
          return `<p>${pair.same ? "同提交" : "跨提交"}对照　<code>${r.commit.slice(0, 9)}</code> ↔ ${jump(partner, label(partner) + " " + partner.run + " · " + partner.commit.slice(0, 9))}</p>`;
        })
        .join("")}
      ${matches.length ? "<small>软件包与版本、测试程序、观察器、Ruyi、VS Code、ExTester、时序方式和预检索引行均一致。</small>" : ""}
      <p>冻结预期　${contract[r.id].checks}</p>
      ${r.faults?.length ? `<p class="stale">断言失败　${escape(r.faults.join("；"))}</p>` : ""}
      <p>${escape(observation(r))}</p>
      <small>${r.pkg ? escape(r.pkg) + " · " : ""}Ruyi ${r.ruyi}${r.additional ? " + 0.55.0" : ""} · VS Code ${escape(r.vscode ?? "未记录")} · ExTester ${escape(r.extester ?? "未记录")}</small>
      <div class="shots">${shots(r, p)}</div>
      <details class="hashes"><summary>来源与文件摘要 · ${files.length} 个文件</summary><dl>
        ${hashes.map(([n, h]) => `<dt>${escape(n)}</dt><dd><code>${h}</code></dd>`).join("")}
      </dl></details>
    </div>
  </details>`;
}
function options(items: Record<string, string>) {
  return Object.entries(items)
    .map(([key, value]) => `<option value="${key}">${value}</option>`)
    .join("");
}
const integrity = (s: string) =>
  createHash("sha256").update(s).digest("base64");
export function renderBoard(
  data: BoardData,
  p: Pictures,
  digest: string,
  archived: boolean,
) {
  const { rows, counts } = data;
  const pairs = comparisons(rows);
  const ids = (["S038", "S035", "S061"] as const).filter((id) =>
    rows.some((r) => r.id === id),
  );
  const tools = Object.fromEntries(ids.map((id) => [id, id + " " + names[id]]));
  const statesUsed = Object.fromEntries(
    Object.entries(states).filter(
      ([s]) => counts[s as keyof typeof counts] > 0,
    ),
  );
  const source = archived ? "仓库归档" : "本地摘要";
  const unjudged = rows.filter((r) => !decisive(r)).length;
  const firstCount = rows.filter(first).length;
  const olderPassed = rows.filter(
    (r) => r.version === "0.1.8" && r.status === "passed",
  ).length;
  const scriptText = `(${interactions.toString()})();`.replaceAll("\r\n", "\n");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'sha256-${integrity(styles)}'; script-src 'sha256-${integrity(scriptText)}'; base-uri 'none'; form-action 'none'">
    <meta name="referrer" content="no-referrer"><title>RuyiSDK · P3 定向复验</title><style>${styles}</style></head>
    <body id="top"><header><div class="line"><div class="row">
      <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true"><path fill="none" stroke="#5ce1c7" stroke-width="3" stroke-linejoin="round" d="M3 16 16 3l13 13-13 13zM3 16h8l5-5 5 5h8M16 11v18"/></svg>
      <b>RuyiSDK</b><span>/</span> VS Code 测试</div>
      <nav class="row"><a href="#records">逐次记录</a><a href="#origin">证据来源</a></nav>
    </div></header><main>
    <div class="line"><h1>P3 定向复验</h1><span class="origin">${source} · ${new Set(rows.map((r) => r.run)).size} 个 Actions 批次</span></div>
    <p>真实 VSIX 与 Ruyi CLI · ${ids.length} 个场景。按运行次数保留旧版对照、脚本问题和未判定结果，不估算自然发生率。</p>
    <div class="totals"><b>${rows.length} 条原始记录</b>${Object.entries(
      statesUsed,
    )
      .map(
        ([s, name]) =>
          `<span class="badge ${s}">${name} ${counts[s as keyof typeof counts]}</span>`,
      )
      .join("")}
      <small>其中 ${olderPassed} 条通过来自旧版对照 · ${unjudged} 条未判定</small>
      ${p.missing ? `<small class="badge blocked">缺图或校验失败 ${p.missing} 处 · 仅保留摘要判定</small>` : ""}</div>
    <div class="line"><h2>风险与复验结论</h2><small>仅依据所选批次 · 待人工审核</small></div>
    <div class="risks">${ids.map((id) => risk(id, data, pairs)).join("")}</div>
    <section id="records"><div class="line"><h2>逐次记录</h2><span role="status" id="count">显示 ${rows.length} / ${rows.length} 条</span></div>
    <p>${firstCount ? "首轮有 " + firstCount + " 条脚本问题，保留各自的原始状态。" : ""}展开一行核对预期、进程、截图与文件摘要。</p>
    <div id="filters">
      <input type="search" aria-label="搜索记录" placeholder="搜索批次、软件包、判定或哈希" id="term">
      <select id="case" aria-label="场景"><option value="">全部场景</option>${options(tools)}</select>
      <select id="status" aria-label="原始状态"><option value="">全部原始状态</option>${options(statesUsed)}</select>
      <select id="role" aria-label="复验条件"><option value="">全部复验条件</option>${options({ proof: "结论依据", control: "旧版对照", same: "同提交对照", cross: "跨提交对照", live: "自然下载", held: "受控时序", first: "首轮脚本问题", script: "全部脚本问题", pending: "未判定", missing: "缺图或校验失败" })}</select>
      <button id="reset">重置</button>
    </div><noscript>离线脚本已禁用，仍可展开记录查看文本与文件摘要。</noscript>
    <div class="columns" aria-hidden="true"><span>场景</span><span>Actions 批次</span><span>插件版本</span><span>原始状态</span><span>复核摘要</span><span>证据类别</span></div>
    ${rows.map((r) => record(r, data, p, pairs)).join("")}
    <p id="empty" hidden>没有匹配的记录。请调整条件或重置筛选。</p>
    </section>
    <footer id="origin"><div class="line"><h2>证据来源</h2><a href="#top">回到顶部 ↑</a></div>
      <p>${source} verified.json · SHA-256 <code>${digest}</code></p>
      <p>内嵌 ${p.images.size} 张去重截图。${p.omitted ? `另有 ${p.omitted} 个截图引用未收入精选归档，保留原始哈希。` : ""}缺图或校验失败 ${p.missing} 处。相同 SHA-256 可对应多个步骤。归档图片已人工核对，本地图片仅核对哈希，外发前需检查敏感信息。</p>
      <p>这里展示复核摘要。缺图时保留原始状态，不补作新判定。原始附件需另行核验。仅主动打开 Actions 链接时需要网络。</p>
    </footer></main>
    <dialog aria-labelledby="caption"><div class="line"><b id="caption"></b><button id="close" autofocus>关闭</button></div>
      <div id="canvas"></div><div class="line"><button id="prev">上一张</button><button id="zoom">原始大小</button><button id="next">下一张</button></div>
      <small id="fingerprint"></small>
    </dialog>
    ${[...p.images].map(([hash, bytes]) => `<template id="img-${hash}"><img alt="" src="data:image/png;base64,${bytes.toString("base64")}"></template>`).join("")}
    <script>${scriptText}</script></body></html>`;
}
