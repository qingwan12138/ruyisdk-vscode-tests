import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  portable,
  auditLedger,
  assemble,
  root,
  target,
  signature,
} from "./ledger";
import { coverage, label, type Report } from "./coverage";
import { board } from "./board";
import { verifyWizardOriginals } from "./wizard";

export const actions =
  "https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/";
const plain = (s: string) =>
  s.replaceAll("|", "｜").replace(/\r?\n/g, " ").replaceAll("<", "&lt;");
export function markdown(r: Report) {
  const c = r.counts;
  const lines = [
    "# 82 个场景的证据与覆盖范围",
    "",
    "[验收说明](README.md) · [交互看板](index.html) · [批次及文件摘要](ledger.json) · [向导复核](wizard/README.md) · [原场景定义](../../p3-2/0.1.9-beta.1/scenarios.md)",
    "",
    "完整判定 " +
      c.complete +
      " 项，部分判定 " +
      c.partial +
      " 项。完整判定可以包含业务失败。每项的证据只适用于所列的测试条件。",
    "原验收按是否出现过失败标注，补测汇总核心变体的首轮与末轮。专项复验和实验单独列在看板中。",
    "",
    "|编号|风险|场景|覆盖|原验收或核心补测|实测要点及边界|关联运行|",
    "|---|---|---|---|---|---|---|",
  ];
  for (const t of r.rows) {
    const runs = [...new Set(t.trials.map((x) => x.run))].map(
      (id) => "[" + id + "](" + actions + id + ")",
    );
    const original = t.original
      ? label(t.original)
      : label(t.first!) + " → " + label(t.last!);
    lines.push(
      "|[" +
        t.id +
        "](../../p3-2/0.1.9-beta.1/scenarios.md#" +
        t.id.toLowerCase() +
        ")|" +
        t.risk +
        "|" +
        plain(t.title) +
        "|" +
        (t.scope === "complete" ? "完整" : "部分") +
        "|" +
        original +
        "|" +
        plain(t.observed) +
        "<br>" +
        plain(t.limit) +
        "|" +
        runs.join("<br>") +
        "|",
    );
  }
  return lines.join("\n") + "\n";
}
export async function archive(args: string[]) {
  const { values: o } = parseArgs({
    args,
    options: { offline: { type: "boolean" }, prepare: { type: "boolean" } },
  });
  assert.ok(!o.prepare || !o.offline, "生成候选归档与比对原件必须分开");
  // prepare writes a candidate only under reports. It cannot bless new data
  // or update a checked-in pin, even when the run set changes.
  const input = o.prepare ? await assemble() : undefined;
  const review = input ? { data: input, ...auditLedger(input) } : portable();
  if (o.offline) {
    await verifyWizardOriginals();
    assert.deepEqual(await assemble(), review.data, "本地原件与已审归档不同");
  }
  const r = coverage(review);
  const files: Record<string, string> = {
    "index.html": board(r, review),
    "coverage.md": markdown(r),
    "ledger.json": JSON.stringify(review.data, null, 2) + "\n",
  };
  mkdirSync(target, { recursive: true });
  for (const [path, text] of Object.entries(files)) {
    if (!o.prepare)
      assert.equal(
        readFileSync(join(root, path), "utf8").replaceAll("\r\n", "\n") ===
          text,
        true,
        path + " 需同步或重新核实",
      );
    // Published links are relative to docs. Keep generated copies in
    // reports usable without duplicating the screenshot tree.
    const local = text.replace(
      /href="(?!#|https:)([^"]+)"/g,
      'href="../../docs/p3-6/frontier/$1"',
    );
    writeFileSync(
      join(target, path),
      path === "index.html"
        ? local
        : path === "coverage.md"
          ? text.replace(
              /\]\((?!https:)([^)]+)\)/g,
              "](../../docs/p3-6/frontier/$1)",
            )
          : text,
    );
  }
  console.log("摘要", signature(review.data), "核心补测", r.first, r.last);
  console.log(r.byRisk, r.byGroup);
  console.log("可审阅", join(target, "index.html"));
}
if (require.main === module)
  archive(process.argv.slice(2)).catch((e) => {
    console.error(String(e).slice(0, 560));
    process.exitCode = 2;
  });
