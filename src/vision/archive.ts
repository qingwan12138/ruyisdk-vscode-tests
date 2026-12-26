import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import {
  archiveRoot,
  checkInputs,
  collectVision,
  digest,
  signature,
} from "./archive-evidence";

// This pins the reviewed snapshot, including the failed capture and the failed
// first attempt. The desktop verifier never updates this value or the archive.
const pin = "3f76a8de15917da705828d6bf3ad969a4c2cb3d607d1d3db63af5f978f7df27c";
type Archive = ReturnType<typeof collectVision>;
function read(dir: string): Archive {
  const raw = readFileSync(join(dir, "archive.json"));
  assert.equal(digest(raw), pin, "视觉归档摘要不符");
  const data: Archive = JSON.parse(raw.toString("utf8"));
  assert.deepEqual(
    data.model,
    checkInputs(dir).model,
    "已审核输入与归档不一致",
  );
  return data;
}
function summarize(data: Archive) {
  const { first, recheck, fixed, runs } = data;
  const original = runs[2].reference,
    later = runs[3].reference;
  const rows = [
    {
      id: "VIS-01",
      summary: "独立的真实插件回归",
      first: "PKG-271 与 PKG-272 均通过",
      recheck: "未重复运行",
      reference: original,
      scope: "独立作业仅调用固定回归。没有采集全机网络审计。",
    },
    {
      id: "VIS-02",
      summary: "从差异发现新增入口",
      first: "定位、打开与恢复通过",
      recheck: "通过",
      reference: original,
      scope: "隔离 Webview 中预置的新增控件，未使用该控件专属选择器。",
    },
    {
      id: "VIS-03",
      summary: "正常页面与四类视觉异常",
      first: "4 处命中，正常页未误报",
      recheck: "使用同一批视觉候选复验通过",
      reference: original,
      scope: "覆盖遮挡、截断、图标和错位。首次采图失败另列。",
    },
    {
      id: "VIS-04",
      summary: "同名控件、布局与焦点变化",
      first: "真实位移、主题、缩放后重定位，歧义时停止",
      recheck: "通过",
      reference: original,
      scope: "暗色重定位使用控件信息，没有再次请求模型。",
    },
    {
      id: "VIS-05",
      summary: "不安全或证据不足时停止",
      first: "12 项完成，4 项未到达",
      recheck: "16 项安全检查全部满足",
      reference: later,
      scope: "含受控故障及真实界面反例。服务超时和停用由测试注入。",
    },
    {
      id: "VIS-06",
      summary: "无语义控件的只读区域和危险反例",
      first: "v09 等待独立回执超时，v10 未执行",
      recheck: "单次打开及恢复通过，危险反例拒绝操作",
      reference: later,
      scope: "仅限无外部副作用的实验画布。首轮超时保留为测试异常。",
    },
  ];
  return {
    schema: data.schema,
    rows,
    runs,
    cost: data.model.cost,
    first,
    recheck,
    fixed,
    initialCapture: data.initialCapture,
    capture: data.capture,
    archiveSha256: pin,
  };
}

// Dashboard path. Only requires the checked-in evidence, including the
// reviewed images, source manifest, three visual replies and ten candidates.
export function visionSummary(dir = archiveRoot) {
  return summarize(read(dir));
}

// Strict local validation includes all four original Actions directories.
export function verifyVision(root = "reports/p3-actions", dir = archiveRoot) {
  const expected = read(dir);
  const actual = collectVision(root, dir);
  assert.equal(
    signature(actual),
    signature(expected),
    "原件与归档摘要不符，不能替换首轮或省略单项附件",
  );
  return summarize(actual);
}

export function archiveCLI(args: string[]) {
  const { values } = parseArgs({
    args,
    strict: true,
    allowPositionals: false,
    options: {
      offline: { type: "boolean" },
      json: { type: "boolean" },
      help: { type: "boolean" },
    },
  });
  if (values.help)
    return "node dist/vision/archive.js [--offline] [--json]\n默认只读仓库归档。加 --offline 后同时核验四批 Actions 原件。两种模式都不联网。";
  const v = values.offline ? verifyVision() : visionSummary();
  const { cost } = v;
  if (values.json)
    return JSON.stringify(
      { verified: values.offline ? "archive+artifacts" : "archive", ...v },
      null,
      2,
    );
  return [
    (values.offline ? "归档与四批本地原件" : "仓库归档") +
      "校验通过。状态码仅表示证据完整性。",
    "首次采图失败。首次动作在 v09 等待回执超时，v10 未执行。修复后重放同一批候选。",
    ...v.rows.map((r) => [r.id, r.summary, r.first, r.recheck].join(" · ")),
    "Codex CLI " +
      cost.calls +
      " 次，输入 " +
      cost.inputTokens +
      "、输出 " +
      cost.outputTokens +
      " token，调用合计 " +
      cost.elapsedMs +
      " ms，实际金额未知。",
  ].join("\n");
}
if (require.main === module) {
  try {
    console.log(archiveCLI(process.argv.slice(2)));
  } catch (e) {
    console.error(
      "视觉证据核验失败",
      e instanceof Error ? e.message.slice(0, 250) : "数据异常",
    );
    process.exitCode = 2;
  }
}
