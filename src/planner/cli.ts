import { parseArgs } from "node:util";
import { fromCursor, readJson, releaseInput } from "./input";
import { planRelease, save } from "./run";
import { verifyEvidence } from "./verify";
import { codex } from "./codex";
import fs from "node:fs";
import { basename, dirname, join } from "node:path";
import { reviewDesign } from "./review";
import { markdown } from "./report";

async function main() {
  const { values: v } = parseArgs({
    options: {
      provider: { type: "string", default: "disabled" },
      changes: { type: "string" },
      from: { type: "string" },
      to: { type: "string" },
      ruyi: { type: "string" },
      catalog: { type: "boolean" },
      verify: { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (v.help) {
    console.log(
      "npm run p3:plan -- (--from <tag> --to <tag> [--ruyi <tag>] | --changes <changes.json>) [--provider codex-cli [--catalog] | --verify <evidence.json>]",
    );
    return;
  }
  if (!["disabled", "codex-cli"].includes(v.provider))
    throw Error("未启用该 provider，不会自动切换模型");
  if (
    v.provider === "codex-cli" &&
    (process.env.CI || process.env.GITHUB_ACTIONS)
  )
    throw Error("个人 Codex CLI 只允许在本地运行，禁止在 CI 使用");
  if (v.catalog && v.provider === "disabled")
    throw Error("--catalog 需要显式指定 --provider codex-cli");
  if (
    v.changes !== undefined
      ? !v.changes ||
        v.from !== undefined ||
        v.to !== undefined ||
        v.ruyi !== undefined
      : !(v.from && v.to)
  )
    throw Error("请指定 --changes，或 --from 和 --to");
  const file = v.changes ?? fromCursor(v.from!, v.to!, v.ruyi ?? "0.55.0");
  const input = releaseInput(readJson(file));
  const { baseline, version, cli, changes } = input.data;
  if (
    !v.changes &&
    (v.from !== baseline ||
      v.to !== version ||
      (v.ruyi ?? "0.55.0") !== cli ||
      basename(dirname(file)) !== input.id)
  )
    throw Error("输入与采集游标或要求的版本对不符，请检查实际对照基线");
  console.log(
    baseline +
      " → " +
      version +
      " · Ruyi " +
      cli +
      " · 文本差异 " +
      changes.length +
      " · 二进制未分析 " +
      input.omitted.length,
  );
  if (v.verify !== undefined) {
    if (v.catalog || v.provider !== "disabled")
      throw Error("离线核验不能启用模型");
    const check = verifyEvidence(readJson(v.verify), input);
    console.log(
      "离线一致性核验通过 · 场景 " +
        check.scenarios +
        " · 目录对照 " +
        (check.matches ?? "无") +
        " · 未调用模型，未执行产品测试",
    );
    return;
  }
  if (v.provider === "disabled") {
    console.log("disabled · 只核对输入，未调用模型，未执行测试");
    return;
  }
  console.log(
    "只读规划 · codex-cli · 首次设计不提供测试目录、历史结果或 Issue",
  );
  const result = await planRelease(input, codex);
  console.log(
    result.reused ? "已复用" : "已生成",
    result.plan.scenarios.length,
    "个候选场景 · 未执行产品测试",
    result.path,
  );
  const dir = dirname(result.path);
  save(join(dir, "evidence.json"), { plan: result.plan });
  fs.writeFileSync(join(dir, "plan.md"), markdown(result.plan));
  if (v.catalog && result.plan.scenarios.length) {
    console.log("独立对照固定目录，只给复用建议");
    const review = await reviewDesign(result.plan.scenarios, codex);
    const report = join(dirname(review.path), "review.md");
    const evidence = { plan: result.plan, review: review.plan };
    verifyEvidence(evidence, input);
    save(join(dirname(review.path), "evidence.json"), evidence);
    fs.writeFileSync(report, markdown(result.plan, review.plan));
    console.log(
      review.reused ? "已复用" : "已完成",
      review.plan.matches.length,
      "条目录对照",
      report,
    );
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : "规划失败");
  process.exitCode = 1;
});
