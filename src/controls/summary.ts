import assert from "node:assert/strict";
import { appendFileSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { wizardLayout } from "../accept/evidence";
import { cases, recheck, checkListenerRun } from "./review";

// Recheck the actual files before upload. Only allow-listed labels and counts
// go into Actions Markdown. Diagnostic text stays in the original artifact.
const statuses: Record<string, string> = {
  passed: "通过",
  failed: "断言失败",
  script: "脚本异常",
  environment: "环境异常",
  blocked: "前置阻塞",
  "not-run": "未执行",
  missing: "缺少报告",
  invalid: "证据不完整",
};
export function wizardSummary(
  root: string,
  refs: string[],
  run: string,
  commit: string,
) {
  const { keys } = wizardLayout(false, refs);
  const lines = [
    "## 虚拟环境创建向导",
    "",
    "VS Code 真实界面 · 目标 VSIX 0.1.9-beta.1 · 模拟 Ruyi 0.55.0",
    "",
    "|用例|语言|结果|核对内容|",
    "|---|---|---|---|",
  ];
  const rows = new Map<string, [string, string]>();
  const errors: string[] = [];
  for (const name of readdirSync(root).filter((n) =>
    /^p1-ui-[\w-]{6}$/.test(n),
  )) {
    const dir = join(root, name);
    try {
      const r = JSON.parse(readFileSync(join(dir, "report.json"), "utf8"));
      assert.equal(r.run, run);
      assert.equal(r.revision, commit);
      assert.equal(r.backend, "fixture");
      assert.equal(r.mode, "ui");
      assert.equal(r.cases.length, 1);
      const [c] = r.cases;
      const key = c.id.slice(3) + (r.language === "zh-cn" ? "-zh" : "");
      assert.ok(keys.includes(key) && !rows.has(key));
      assert.equal(c.id, "P3-" + key.slice(0, 4));
      assert.equal(r.language, key.endsWith("-zh") ? "zh-cn" : "en");
      assert.ok(Object.hasOwn(statuses, c.status));
      let note = "保留原始报告";
      if (c.status === "passed") {
        assert.equal(r.runnerExit, 0);
        assert.equal(r.exitCode, 0);
        assert.equal(r.ruyi.simulated, true);
        assert.equal(
          r.installed,
          "ruyisdk.ruyisdk-vscode-extension@0.1.9-beta.1",
        );
        const steps = c.actual.steps;
        assert.ok(steps.length > 0 && c.actual.trace.length > 0);
        assert.deepEqual(c.actual.unexpected, []);
        for (const f of [c.screenshot, ...steps.map((s: any) => s.image)]) {
          assert.match(f, /^[\w.-]+\.png$/);
          const image = readFileSync(join(dir, f));
          assert.ok(
            image.length > 1000 && image.readUInt32BE(0) === 0x89504e47,
          );
        }
        assert.ok(statSync(join(dir, "raw.log")).size > 0);
        const id = cases.find((k) => k === key);
        if (id) recheck(id, r, dir);
        note =
          steps.length + " 张步骤截图" + (id ? " · 已复核调用和界面状态" : "");
        if (key === "S067") note += " · 录屏 " + c.actual.video.frames + " 帧";
        if (key === "S073")
          note += " · 进度关闭 " + c.actual.timing.delayMs + " 毫秒";
      }
      rows.set(key, [c.status, note]);
    } catch (e) {
      errors.push(name + " " + String(e).slice(0, 300));
    }
  }
  let pass = 0;
  for (const k of keys) {
    const [status, note] = rows.get(k) ?? ["missing", "见原始日志"];
    const lang = k.endsWith("-zh") ? "简中" : "英文";
    lines.push(
      "|" +
        k.slice(0, 4) +
        "|" +
        lang +
        "|" +
        statuses[status] +
        "|" +
        note +
        "|",
    );
    if (status === "passed") pass++;
  }
  lines.push(
    "",
    pass +
      " / " +
      keys.length +
      " 次界面执行通过，按用例编号去重共 " +
      new Set(keys.map((k) => k.slice(0, 4))).size +
      " 项。",
  );
  if (keys.includes("S068")) {
    let status = "证据不完整";
    try {
      const s = checkListenerRun(
        JSON.parse(readFileSync(join(root, "picker-events.json"), "utf8")),
        run,
        commit,
      );
      status = s.status === "pass" ? "通过" : "未通过";
      if (s.status !== "pass") errors.push("S068 " + s.status);
    } catch (e) {
      errors.push("S068 " + String(e).slice(0, 300));
    }
    lines.push(
      "",
      "S068 独立源码对照 · 模拟选择器监听与释放检查" +
        status +
        "。单列，不计入界面通过数。",
    );
  }
  if (errors.length)
    lines.push("", "存在缺失、重复或不一致的证据，见复核步骤日志。");
  return {
    text: lines.join("\n") + "\n",
    errors,
    ok: !errors.length && pass === keys.length,
  };
}

if (require.main === module) {
  const { FOCUS, GITHUB_RUN_ID, GITHUB_SHA, GITHUB_STEP_SUMMARY } = process.env;
  assert.ok(FOCUS && GITHUB_RUN_ID && GITHUB_SHA && GITHUB_STEP_SUMMARY);
  const result = wizardSummary(
    "reports",
    FOCUS.split(","),
    GITHUB_RUN_ID,
    GITHUB_SHA,
  );
  appendFileSync(GITHUB_STEP_SUMMARY, result.text);
  for (const issue of result.errors) console.error(JSON.stringify(issue));
  if (!result.ok) process.exitCode = 1;
}
