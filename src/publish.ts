import fs from "node:fs";
import { dirname, join, basename, resolve, sep } from "node:path";
import { catalog } from "./catalog";
import type { Finding } from "./analyze";
type Issue = { number: number; state: "open" | "closed"; title: string };
type Row = {
  id: string;
  ext: string;
  cli: string;
  mode: string;
  backend: string;
  status: string;
  reason: string;
  related?: Issue[];
  note?: string;
  repeat?: string;
  image?: string;
  group?: string;
};
type Batch = {
  run: string;
  mode: string;
  full: boolean;
  complete: boolean;
  rows: Row[];
};
const url =
  "https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/";
const upstream = "https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/";
const read = (file: string) =>
  JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
const write = (file: string, obj: unknown) =>
  fs.writeFileSync(file, JSON.stringify(obj));
const key = (r: Row) => [r.id, r.mode, r.backend].join("/");
function signatureNumber(reason: string) {
  const number =
    Number(reason.match(/^(?:已知|历史)特征 #(271|272|304)\b/)?.[1]) ||
    (
      { "版本提示重复 Ruyi": 273, 下载总量与悬浮提示不一致: 270 } as Record<
        string,
        number
      >
    )[reason];
  return number;
}
export function matchIssues(reason: string, index: Issue[]) {
  const number = signatureNumber(reason);
  const words =
    reason.match(
      /wlink|下载|进度|搜索|安装|更新|提示|版本|重复|虚拟环境|新闻|软件包/gi,
    ) ?? [];
  return index
    .filter(
      (i) =>
        i.number === number ||
        new Set(
          words.filter((w) => i.title.toLowerCase().includes(w.toLowerCase())),
        ).size >= 2,
    )
    .sort((a, b) => Number(b.number === number) - Number(a.number === number))
    .slice(0, 5);
}
export function events(batch: Batch, history: Batch[]) {
  if (
    history.some((b) => b.run === batch.run) ||
    history.some((b) => +b.run > +batch.run)
  )
    return [];
  const notes = new Set<string>();
  if (batch.full)
    notes.add(batch.complete ? "完整回归已结束" : "完整回归有缺失，请核查");
  for (const r of batch.rows) {
    if (r.group) continue;
    const prior = history
      .filter((b) => b.mode === batch.mode)
      .flatMap((b) => b.rows)
      .find((p) => key(p) === key(r) && p.cli === r.cli);
    if (
      r.status === "passed" &&
      prior?.status === "failed" &&
      prior.repeat === "同类断言再次失败" &&
      prior.ext !== r.ext &&
      !batch.rows.some(
        (x) => key(x) === key(r) && x.cli === r.cli && x.status === "failed",
      )
    )
      notes.add(
        "疑似修复 " +
          r.id +
          " · Ruyi " +
          r.cli +
          " · 插件 " +
          prior.ext.slice(0, 10) +
          " → " +
          r.ext.slice(0, 10) +
          "，请核对版本顺序及原因",
      );
    const prev = history
      .flatMap((b) => b.rows)
      .find((p) => key(p) === key(r) && p.cli === r.cli && p.ext === r.ext);
    if (
      r.status === "failed" &&
      r.repeat === "同类断言再次失败" &&
      !signatureNumber(r.reason) &&
      !(prev?.reason === r.reason && prev.repeat === r.repeat)
    )
      notes.add("待核实的新失败 " + r.id + " · " + r.reason);
    if (
      r.status === "passed" &&
      prev?.status === "failed" &&
      prev.repeat === "同类断言再次失败"
    )
      notes.add("疑似恢复 " + r.id + "（相同版本复测通过，需人工确认）");
    if (
      ["environment", "blocked"].includes(r.status) &&
      prev?.status === r.status &&
      prev.reason === r.reason
    )
      notes.add("连续异常 " + r.id + " · " + r.reason);
  }
  return [...notes];
}
function seed(): Batch[] {
  return ["49973860308", "49840317924"].map((run) => {
    const d = read("docs/archive/matrix-" + run + ".json");
    return {
      run,
      mode: "matrix",
      full: true,
      complete: true,
      rows: Object.entries<string>(d.results).map(([key, status]) => {
        const [job, mode, id] = key.split("/");
        return {
          id,
          mode,
          status,
          backend: job.split("-")[0],
          ext: "9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7",
          cli: job.startsWith("fixture") ? "—" : "0.55.0",
          reason: "归档记录",
        };
      }),
    };
  });
}
function generate() {
  const [root, run] = process.argv.slice(2);
  if (!/^\d+$/.test(run)) throw Error("需要 Actions 编号");
  const verdict = read(join(root, "p2-verdict/verdict.json"));
  const analysis = read(join(root, "p2-analysis/analysis.json"));
  const plan = read(join(root, "p2-plan/plan.json"));
  if (String(verdict.run) !== run || analysis.findings.length !== verdict.first)
    throw Error("报告不一致");
  const index: Issue[] = fs
    .readFileSync("reports/p2-index.jsonl", "utf8")
    .trim()
    .split(/\r?\n/)
    .map((s) => JSON.parse(s));
  if (!index.length) throw Error("上游索引为空");
  const site = "reports/site",
    review = "reports/review";
  for (const path of [site, review]) fs.mkdirSync(path, { recursive: true });
  const drafts = new Map<string, string[]>();
  const rows: Row[] = analysis.findings.map((f: Finding, n: number) => {
    const { id, ext, cli, backend, mode } = f.task;
    const { status, reason } = f;
    if (![id, ext, cli, backend, mode].every((x) => /^[\w.+-]+$/.test(x)))
      throw Error("无效版本或用例");
    const r: Row = {
      id,
      ext,
      cli,
      backend,
      mode,
      status,
      reason,
      group: f.affectedBy,
    };
    if (status !== "failed") return r;
    r.related = matchIssues(reason, index);
    const issue = verdict.issues.find(
      (i: Finding) => i.file === f.file && i.task.id === id,
    );
    r.repeat = issue?.verdict;
    const file = resolve(root, f.file);
    if (
      !file.startsWith(resolve(root) + sep) ||
      basename(file) !== "report.json"
    )
      throw Error("报告路径异常");
    const report = read(file);
    const test = report.cases.find((c: any) => c.id === id);
    const a = test?.actual;
    if (Array.isArray(a?.rawProgress) && Array.isArray(a?.progress))
      r.note =
        "CLI 进度记录 " +
        a.rawProgress.length +
        " 条，界面进度记录 " +
        a.progress.length +
        " 条";
    const image = run + "-" + id + ".png";
    if (fs.existsSync(join("web", image))) {
      r.image = image;
    }
    if (r.group) return r;
    const def = catalog.find((c) => c.id === id);
    let shot = "";
    if (
      test?.screenshot &&
      /^[\w.-]+\.png$/.test(test.screenshot) &&
      fs.existsSync(join(dirname(file), test.screenshot))
    ) {
      const png = id + "-" + n + ".png";
      fs.copyFileSync(join(dirname(file), test.screenshot), join(review, png));
      shot = "![失败截图](" + png + ")";
    }
    const links = r.related
      .map(
        (i) =>
          "[" +
          i.state +
          " #" +
          i.number +
          "](" +
          upstream +
          i.number +
          ") " +
          i.title,
      )
      .join("\n\n");
    const known = signatureNumber(reason);
    const title = known ? "参考-" + known : id;
    const lines = drafts.get(title) ?? [
      known
        ? "# 补充证据 · #" +
          known +
          " " +
          (index.find((x) => x.number === known)?.title ?? reason)
        : "# [Bug] " + id + " · " + reason,
      "仅供人工审核。" +
        (links
          ? "请先核对已有问题，已关闭的问题也需要确认是否复发。"
          : "未匹配到上游标题，仍需核实。"),
      links,
    ];
    lines.push(
      "## " + id + " · " + backend + " / " + mode,
      "插件 " +
        ext +
        " (" +
        report.version +
        ") · " +
        (backend === "fixture" ? "模拟数据" : "Ruyi " + cli) +
        " · Ubuntu 24.04 · VS Code " +
        (report.expectedCode ?? "见报告"),
      "复现步骤：" +
        (reason === "已知特征 #304"
          ? "1. 更新 Ruyi 索引并打开 RuyiSDK Packages。\n2. 展开 emulator 下的 qemu-system-riscv-upstream，悬停未安装版本并记录大小。\n3. 点击安装，在下载过程中观察 VS Code 进度通知，同时核对 CLI 事件。\n4. 下载结束后核对已安装状态。"
          : (def?.steps ?? test?.steps ?? "见运行记录")),
      "预期：" + (def?.expected ?? test?.expected ?? "见运行记录"),
      "实际：" + reason + " " + (r.note ?? ""),
      "断言摘要 " +
        JSON.stringify(
          String(test?.error ?? reason)
            .split("\n")[0]
            .slice(0, 300),
        ),
      "复测：" + (r.repeat ?? "未复测"),
      "[原始记录](" +
        url +
        run +
        ") · " +
        f.file +
        " " +
        (issue?.repeat?.file ?? ""),
      shot,
    );
    drafts.set(title, lines);
    return r;
  });
  const current: Batch = {
    run,
    rows,
    mode: plan.mode,
    full: !!plan.full,
    complete: !!verdict.complete,
  };
  const history: Batch[] = fs.existsSync("reports/previous/records.json")
    ? read("reports/previous/records.json")
    : seed();
  const notes = events(current, history);
  const batches = [current, ...history.filter((b) => b.run !== run)]
    .sort((a, b) => +b.run - +a.run)
    .slice(0, 40);
  for (const b of batches)
    for (const r of b.rows)
      if (r.image && /^\d+-[\w-]+\.png$/.test(r.image))
        fs.copyFileSync(join("web", r.image), join(site, r.image));
  write(site + "/records.json", batches);
  fs.copyFileSync("web/index.html", site + "/index.html");
  write(site + "/cases.json", catalog);
  for (const [id, lines] of drafts)
    fs.writeFileSync(review + "/" + id + ".md", lines.join("\n\n"));
  write(
    review + "/matches.json",
    rows.filter((r) => r.status === "failed"),
  );
  const stats =
    rows.filter((r) => r.status === "passed").length +
    "/" +
    rows.length +
    " 通过 · " +
    drafts.size +
    " 份审核草稿";
  const digest = [
    "[查看看板](https://qingwan12138.github.io/ruyisdk-vscode-tests/) · [回归记录](" +
      url +
      run +
      ") · [审核附件](" +
      url +
      process.env.GITHUB_RUN_ID +
      ")",
    stats,
    ...notes,
  ].join("\n\n");
  write("reports/notice.json", { run, digest, send: notes.length > 0 });
  console.log(stats, notes);
}
if (require.main === module) generate();
