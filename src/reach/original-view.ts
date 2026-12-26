import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export type OriginalCard = {
  id: "I312" | "I313";
  run: string;
  commit: string;
  version: string;
  vscode: string;
  ruyi: string;
  status: string;
  cause: string;
  pkg?: string;
  facts: { name: string; value: string }[];
  faults: string[];
  hash: string;
  files: Record<string, string>;
  screens: { stage: string; file: string }[];
};

// Titles and user conditions come from the two tickets in docs/p3-6/planning.json.
// Neither the status nor the upstream reproduction is inferred from the images.
const issues = {
  I312: {
    title: "取消安装被提示为“安装失败”",
    condition:
      "确认安装较大的软件包，下载进行时点击进度通知中的 Cancel，核对通知和详情。主动取消应与安装错误区分。",
  },
  I313: {
    title: "0.1.9-beta.1 安装过程中左侧包树不再显示“安装中”状态",
    condition:
      "下载期间对照右下角进度通知，查看包树中的同一版本行。文字、转圈或禁用安装按钮都可表达安装中状态。",
  },
};
const statuses = new Map(
  Object.entries({
    passed: "通过",
    failed: "断言失败",
    blocked: "阻塞",
    "not-run": "未执行",
    environment: "环境异常",
    script: "脚本错误",
    skipped: "跳过",
    "known-limit": "已知限制",
  }),
);
const stages = new Map(
  Object.entries({
    selectPackage: "选择软件包",
    install: "确认安装",
    observeTransfer: "确认下载进度",
    cancel: "点击取消",
    readNotice: "查看通知",
    readDetails: "通知详情",
    inspectRow: "查看版本行",
    waitForFinish: "等待安装结束",
    checkState: "核对终态",
  }),
);
const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const link = (href: string, caption: string) =>
  `<a href="${href}" target="_blank" rel="noopener noreferrer">${caption} ↗</a>`;

function screenshot(
  c: OriginalCard,
  pictures: Map<string, Buffer>,
  file: string,
  stage: string,
) {
  const hash = Object.hasOwn(c.files, file) ? c.files[file] : "";
  const bytes = pictures.get(hash);
  if (!bytes) return '<span class="missing">未收录</span>';
  if (
    !/^[a-f0-9]{64}$/.test(hash) ||
    bytes.length < 45 ||
    bytes.length > 4 * 1024 * 1024 ||
    bytes.subarray(0, 16).toString("hex") !==
      "89504e470d0a1a0a0000000d49484452" ||
    bytes.subarray(-12).toString("hex") !== "0000000049454e44ae426082" ||
    !bytes.readUInt32BE(16) ||
    !bytes.readUInt32BE(20) ||
    bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 24000000 ||
    createHash("sha256").update(bytes).digest("hex") !== hash
  )
    return '<span class="missing">未收录 · 图片校验失败</span>';
  return `<button class="thumb" aria-label="放大 ${escape(stage)}" aria-haspopup="dialog" data-hash="${hash}">
    <img alt="${escape(stage)}" loading="lazy" src="data:image/png;base64,${bytes.toString("base64")}"></button>`;
}

function article(
  c: OriginalCard,
  index: number,
  pictures: Map<string, Buffer>,
) {
  assert.ok(
    typeof c.id === "string" && Object.hasOwn(issues, c.id),
    "只支持 I312 和 I313",
  );
  assert.ok(
    typeof c.run === "string" && /^[1-9]\d{0,15}$/.test(c.run),
    "无效的 Actions 批次",
  );
  const issue = issues[c.id],
    number = c.id.slice(1);
  const upstream = link(
    "https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/" + number,
    "#" + number,
  );
  const run = link(
    "https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/" +
      c.run,
    "Actions " + c.run,
  );
  const status = statuses.get(c.status) ?? "未判定";
  const tone =
    c.status === "passed" ? "good" : c.status === "failed" ? "bad" : "pending";
  const files = Object.entries(c.files);
  const screens = c.screens
    .map(({ file, stage }, i) => {
      const title = stages.get(stage) ?? stage;
      return `<li>
      ${screenshot(c, pictures, file, title)}
      <span><b>${i + 1}</b> ${escape(title)}</span><small>${escape(file)}</small>
    </li>`;
    })
    .join("");
  return `<article id="record-${index}">
    <div class="line"><h2>${upstream} ${issue.title}</h2>${run}</div>
    <p class="condition"><strong>用户操作</strong>　${issue.condition}</p>
    <p class="env">复验环境 · 插件 ${escape(c.version)} · VS Code ${escape(c.vscode)} · Ruyi ${escape(c.ruyi)}${c.pkg ? " · " + escape(c.pkg) : ""}</p>
    <div class="review">
      <div><h3>原始状态　<span class="${tone}">${status}</span> <code>${escape(c.status)}</code></h3>
        <p><strong>复核归因</strong>　${escape(c.cause.trim() || "待核对")}</p>
        ${c.faults.length ? `<h3>失败点</h3><ul>${c.faults.map((f) => `<li>${escape(f)}</li>`).join("")}</ul>` : ""}
      </div>
      <div><h3>实测事实</h3>${c.facts.length ? `<dl>${c.facts.map(({ name, value }) => `<dt>${escape(name)}</dt><dd>${escape(value)}</dd>`).join("")}</dl>` : "<p>暂无实测事实。</p>"}</div>
    </div>
    <h3>取证顺序</h3>
    ${screens ? `<ol>${screens}</ol>` : "<p>未收录截图。</p>"}
    <details><summary>提交与 SHA-256 摘要 · ${files.length} 个文件</summary>
      <dl><dt>测试仓库提交</dt><dd><code>${escape(c.commit)}</code></dd>
        <dt>受限 TypeScript 程序</dt><dd><code>${escape(c.hash)}</code></dd>
        ${files.map(([name, hash]) => `<dt>${escape(name)}</dt><dd><code>${escape(hash)}</code></dd>`).join("")}
      </dl>
    </details>
  </article>`;
}

export function renderOriginal(
  cards: OriginalCard[],
  pictures: Map<string, Buffer>,
  archived = false,
): string {
  const records = cards.map((c, i) => article(c, i, pictures)).join("");
  const nav = cards
    .map(
      (c, i) =>
        `<a href="#record-${i}">${c.id} · ${c.run} <b>${statuses.get(c.status) ?? "未判定"}</b></a>`,
    )
    .join("");
  const script = `(${viewer.toString()})();`.replaceAll("\r\n", "\n");
  const hash = (s: string) => createHash("sha256").update(s).digest("base64");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'sha256-${hash(css)}'; script-src 'sha256-${hash(script)}'; base-uri 'none'; form-action 'none'">
    <meta name="referrer" content="no-referrer"><title>RuyiSDK · 软件包安装原问题复验</title><style>${css}</style></head>
    <body id="top"><header><div class="line"><div class="brand">
      <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><path fill="none" stroke="#5ce1c7" stroke-width="3" stroke-linejoin="round" d="M3 16 16 3l13 13-13 13zM3 16h8l5-5 5 5h8M16 11v18"/></svg>
      <b>RuyiSDK</b> / VS Code 测试</div><a href="#scope">复验范围</a></div></header>
    <main><div class="line"><h1>软件包安装 · 原问题复验</h1>
      <strong>${new Set(cards.map((c) => c.id)).size} 个原问题 · ${cards.length} 条记录</strong></div>
    <p>原问题环境 · Linux x86_64 · 插件 0.1.9-beta.1 · VS Code 1.134.0 · Ruyi 0.56.0-beta.20261217</p>
    <p>${archived ? "离线归档 · 仅展示历史记录，本次未执行测试。" : ""}断言失败可能有多种原因。是否复现原问题，请查看各次复核归因。</p>
    <nav aria-label="按记录跳转">${nav}</nav>
    ${records || "<p>暂无复验记录。</p>"}
    <footer id="scope"><div class="line"><h2>复验范围</h2><a href="#top">回到顶部 ↑</a></div>
      <p>本批仅统计 I312 和 I313 的记录。同一问题的多次运行分别保留，延伸复验单独统计。</p>
      <p><strong>#312</strong> 核对主动取消是否被提示为安装失败。<strong>S035</strong> 检查版本响应延迟时，取消后是否仍启动安装进程。</p>
      <p><strong>#313</strong> 核对下载时包树是否显示安装中状态。<strong>S038</strong> 检查同一版本能否重复发起并发安装。</p>
      <p>截图仅用于复核。未收录的图片不影响原始状态。打开 Issue 或 Actions 链接时需要联网。</p>
    </footer></main>
    <dialog aria-labelledby="caption"><div class="line"><b id="caption"></b><button id="close" autofocus>关闭</button></div>
      <div id="canvas"><img alt=""></div>
      <div class="line"><button id="prev">上一张</button><button id="zoom">原始大小</button><button id="next">下一张</button></div>
      <small id="digest"></small>
    </dialog><script>${script}</script></body></html>`;
}

// Only the fixed viewer is executable. All labels come from escaped markup.
function viewer() {
  const dialog = document.querySelector("dialog")!;
  const canvas = document.getElementById("canvas")!;
  const image = canvas.querySelector("img")!;
  const button = (id: string) =>
    document.getElementById(id) as HTMLButtonElement;
  const prev = button("prev"),
    next = button("next"),
    zoom = button("zoom");
  let list: HTMLButtonElement[] = [],
    at = 0;
  function show(i: number) {
    if (!list[i]) return;
    at = i;
    const source = list[i].querySelector("img")!;
    image.src = source.src;
    image.alt = source.alt;
    document.getElementById("caption")!.textContent =
      list[i].parentElement!.innerText;
    document.getElementById("digest")!.textContent =
      "SHA-256 " + list[i].dataset.hash;
    prev.disabled = i === 0;
    next.disabled = i === list.length - 1;
    canvas.classList.remove("full");
    zoom.textContent = "原始大小";
  }
  for (const thumb of document.querySelectorAll<HTMLButtonElement>(".thumb"))
    thumb.onclick = () => {
      list = [
        ...thumb.closest("ol")!.querySelectorAll<HTMLButtonElement>(".thumb"),
      ];
      show(list.indexOf(thumb));
      dialog.showModal();
    };
  prev.onclick = () => show(at - 1);
  next.onclick = () => show(at + 1);
  zoom.onclick = () =>
    (zoom.textContent = canvas.classList.toggle("full")
      ? "适合窗口"
      : "原始大小");
  button("close").onclick = () => dialog.close();
  // At either end the clicked button becomes disabled and may lose focus.
  document.addEventListener("keydown", (e) => {
    if (!dialog.open || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key === "ArrowLeft") show(at - 1);
    if (e.key === "ArrowRight") show(at + 1);
  });
}

const css = `
:root{color-scheme:light dark;--page:#f4f7fa;--paper:white;--ink:#112e42;--muted:#486377;--line:#d9e3ea;--link:#065d82;--green:#006f63;--red:#a0341c;--gold:#775013}
@media(prefers-color-scheme:dark){:root{--page:#0c1a24;--paper:#132733;--ink:#e5f0f8;--muted:#adc3d1;--line:#385562;--link:#9ed7ff;--green:#82e6ce;--red:#ffac96;--gold:#ffd48d}}
*{box-sizing:border-box;min-width:0}
body{margin:0;color:var(--ink);background:var(--page);font:15px/1.6 "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
main,header>div{max-width:1200px;padding:0 28px;margin:auto}
header{background:#112e42;color:white}header>div{min-height:60px}header a{color:#c4fff2}
.line,.brand,nav{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.line{justify-content:space-between}.brand b{font-size:18px}main{padding-block:26px 44px}
h1,h2,h3,p,dl,dd{margin:0}h1{font-size:clamp(23px,2.6vw,31px)}h2{font-size:19px;text-wrap:balance}h3{font-size:15px;margin-bottom:8px}
p{margin-top:5px;color:var(--muted)}p strong,h3{color:var(--ink)}
a{color:var(--link);text-underline-offset:4px}a:hover{text-decoration-thickness:2px}
nav{margin:18px 0}nav a,button{padding:7px 12px;border:1px solid var(--line);background:var(--paper);border-radius:8px;font:inherit;text-decoration:none}
nav b{margin-left:5px;color:var(--ink)}button{color:var(--ink)}button,summary{cursor:pointer}
:focus-visible{outline:3px solid #d68f32;outline-offset:3px}
button:disabled{opacity:.55;cursor:default}
nav a:hover,button:enabled:hover{border-color:var(--link)}
article,dialog{padding:22px;background:var(--paper);border:1px solid var(--line);color:var(--ink);border-radius:14px}
article{scroll-margin-top:14px;margin:0 0 18px}article:target{border-color:var(--link)}
.condition{margin-top:12px}.env,small,code,footer{font-size:13px;color:var(--muted)}code{font-weight:400}
.review{display:grid;grid-template-columns:1fr 1.2fr;gap:24px;margin:18px 0;padding:15px;background:var(--page);border-radius:10px}
.review p+h3{margin-top:12px}.review p,li,dl{font-size:14px}.review p,li{color:var(--ink)}
.good{color:var(--green)}.pending,.missing{color:var(--gold)}.bad,ul li{color:var(--red)}
ul{padding-left:20px;margin:0}dl{display:grid;grid-template-columns:minmax(100px,30%) 1fr;gap:5px 12px}dt{color:var(--muted)}
ol{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(195px,100%),1fr));gap:12px;list-style:none;padding:0;margin:0 0 15px}
ol li{max-width:460px}ol b{color:var(--green);margin-right:5px}li small{display:block}
.thumb,.missing{display:grid;place-items:center;width:100%;aspect-ratio:16/10;padding:0;border-radius:7px;overflow:hidden;margin-bottom:6px}
.thumb{cursor:zoom-in;background:#101c26}.thumb img{width:100%;height:100%;object-fit:contain;min-height:0}
.missing{background:var(--page);border:1px dashed var(--line)}details{border-top:1px solid var(--line);padding-top:12px}summary{color:var(--link)}details dl{margin-top:12px}
footer{padding-top:10px}footer h2{font-size:17px}
dialog{width:min(1400px,96vw);max-width:none;max-height:96dvh;padding:14px;overscroll-behavior:contain}dialog::backdrop{background:#071420ce}dialog b{flex:1}dialog small{display:block;margin-top:6px}
#canvas{margin:10px 0;overflow:auto;max-height:64dvh;background:#101c26}#canvas img{display:block;max-width:100%;max-height:64dvh;margin:auto}#canvas.full img{max-width:none;max-height:none}
@media(max-width:760px){.review{grid-template-columns:1fr;gap:14px}body{font-size:14px}main,header>div{padding-inline:13px}article,dialog{padding:14px}h2{font-size:17px}.review{padding:11px}ol{grid-template-columns:repeat(auto-fit,minmax(min(155px,100%),1fr))}}
@media(max-width:480px){header>div{padding-block:9px}.line,.brand{gap:6px}nav{display:grid;gap:7px}main{padding-block:15px}.brand b{font-size:16px}details dl{display:block}details dd{margin-bottom:8px}button{padding-inline:7px}dialog{padding:9px}.review dl{grid-template-columns:minmax(72px,30%) 1fr}}
`;
