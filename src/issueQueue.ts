import { proposal, type Receipt } from "./issueAudit";
import fs from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { catalog } from "./catalog";
import { newest } from "./discover";

const upstream = "ruyisdk/ruyisdk-vscode-extension";
const root = "repos/" + upstream + "/issues";
const mapped: Record<number, string> = {
  108: "NEWS-01",
  135: "VENV-04",
  144: "VENV-02",
  231: "SDK-13",
  270: "SDK-07",
  271: "PKG-271",
  272: "PKG-272",
  273: "SDK-16",
  294: "NEWS-06",
  295: "VENV-05",
  297: "BETA-COUNT",
  304: "SDK-DOWNLOAD",
  307: "BUILD-307",
  308: "SDK-308",
  309: "VENV-309",
  310: "PKG-310",
  311: "SDK-311",
  312: "PKG-312",
  313: "PKG-313",
};
export function issueTarget(n: number) {
  const id = mapped[n];
  if (!id) return;
  const c = catalog.find((c) => c.id === id);
  assert.ok(c, "未注册用例 " + id);
  const backend = "backend" in c && c.backend ? c.backend : "real";
  return { id, mode: c.kind, backend };
}
export function issueNumber(input: string) {
  if (!input) return;
  if (!/^#?[1-9]\d{0,8}$/.test(input)) throw Error("请填写单个上游 Issue 编号");
  return Number(input.replace("#", ""));
}
type Raw = {
  number: number;
  title: string;
  body: string | null;
  user: { login: string } | null;
  state: string;
  updated_at: string;
  labels: { name: string }[];
  pull_request?: unknown;
  comments: number;
};
type Comment = {
  id: number;
  user: { login: string } | null;
  body: string;
  updated_at: string;
};
type Ticket = {
  number: number;
  title: string;
  author: string;
  labels: string[];
  state: string;
  updated: string;
  body: string;
  comments: Comment[];
  attachments: string[];
  manual: boolean;
  target?: ReturnType<typeof issueTarget>;
  digest: string;
  changes: string[];
  event?: string;
};
export function scan(
  items: Raw[],
  previous: Ticket[],
  manual: number | undefined,
  comments: (n: number) => Comment[],
) {
  const prior = new Map(previous.map((x) => [x.number, x]));
  const tickets = new Map<number, Ticket>();
  for (const x of items) {
    if (x.pull_request || tickets.has(x.number)) continue;
    const old = prior.get(x.number),
      author = x.user?.login ?? "",
      labels = x.labels.map((l) => l.name);
    const pinned = x.number === manual || old?.manual === true;
    const target = issueTarget(x.number);
    if (
      !pinned &&
      !old &&
      !target &&
      author.toLowerCase() !== "qingwan12138" &&
      !labels.some((l) => /^(bug|regression)$/i.test(l))
    )
      continue;
    const body = x.body ?? "";
    const notes =
      x.comments === 0
        ? []
        : old?.updated === x.updated_at && old.comments.length === x.comments
          ? old.comments
          : comments(x.number);
    if (notes.length !== x.comments)
      throw Error("评论数量变化，请重新扫描 #" + x.number);
    const attachments = [
      ...new Set(
        [body, ...notes.map((c) => c.body)].flatMap(
          (t) =>
            t.match(
              /https:\/\/(?:github\.com\/user-attachments\/|user-images\.githubusercontent\.com\/)[^\s"'<>)\]]+/g,
            ) ?? [],
        ),
      ),
    ];
    const digest = createHash("sha256")
      .update(JSON.stringify([x.title, body, notes]))
      .digest("hex");
    const changes: string[] = [];
    if (!old) changes.push("首次发现");
    else {
      if (old.state !== x.state)
        changes.push(x.state === "open" ? "重新打开" : "已关闭");
      if (old.digest !== digest) changes.push("内容更新");
      if (old.target?.id !== target?.id) changes.push("用例映射变化");
    }
    tickets.set(x.number, {
      number: x.number,
      title: x.title,
      author,
      labels,
      state: x.state,
      updated: x.updated_at,
      body,
      comments: notes,
      manual: pinned,
      attachments,
      target,
      digest,
      changes,
      event:
        old &&
        (old.state !== x.state ||
          (target && !old.target && x.state === "closed"))
          ? x.state + "-" + x.updated_at
          : old?.event,
    });
  }
  if (manual && !tickets.has(manual))
    throw Error("找不到该 Issue，PR 不纳入测试");
  return [...tickets.values()].sort((a, b) => b.number - a.number);
}
function gh(...args: string[]) {
  return execFileSync("gh", args, {
    encoding: "utf8",
    timeout: 120000,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
  });
}
function pages(path: string) {
  return JSON.parse(gh("api", "--paginate", "--slurp", path));
}
export function rechecks(rows: Ticket[], history: Receipt[], manual?: number) {
  return rows.flatMap((x) => {
    if (!x.target || !["ui", "offline"].includes(x.target.mode)) return [];
    if (
      manual
        ? manual !== x.number
        : !x.event ||
          history.some(
            (a) =>
              a.number === x.number &&
              a.event === x.event &&
              ["passed", "failed"].includes(a.status),
          )
    )
      return [];
    return [{ number: x.number, event: x.event ?? "manual", ...x.target }];
  });
}
export function ticketsFromUpstream(
  previous: Ticket[],
  manual?: number,
  since?: string,
) {
  const items: Raw[] = pages(
    root +
      "?state=all&per_page=100" +
      (since ? "&since=" + encodeURIComponent(since) : ""),
  ).flat();
  return scan(items, previous, manual, (n) =>
    pages(root + "/" + n + "/comments?per_page=100")
      .flat()
      .map(({ id, user, body, updated_at }: Comment) => ({
        id,
        user: user && { login: user.login },
        body,
        updated_at,
      })),
  );
}

function main() {
  const manual = issueNumber(process.argv[2] ?? "");
  const dir = "reports/issue-queue",
    file = join(dir, "issues.json");
  fs.mkdirSync(dir, { recursive: true });
  const env = process.env;
  if (env.GITHUB_ACTIONS === "true") {
    const artifacts = pages(
      "repos/" +
        env.GITHUB_REPOSITORY +
        "/actions/artifacts?name=issue-queue&per_page=100",
    ).flatMap((p: any) => p.artifacts);
    const last = newest(artifacts, env.GITHUB_REF_NAME!, env.GITHUB_RUN_ID);
    if (last)
      gh(
        "run",
        "download",
        String(last.workflow_run.id),
        "-n",
        "issue-queue",
        "-D",
        dir,
      );
  }
  const previous: Ticket[] = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : [];
  const rows = ticketsFromUpstream(previous, manual);
  const pending = rows.filter((x) => !x.target);
  const history: Receipt[] = fs.existsSync("reports/audit/history.json")
    ? JSON.parse(fs.readFileSync("reports/audit/history.json", "utf8"))
    : [];
  const checks = env.AUDIT === "true" ? rechecks(rows, history, manual) : [];
  if (manual && env.AUDIT === "true" && !checks.length)
    throw Error("没有可调度的 UI 复验");
  fs.writeFileSync(
    join(dir, "candidates.json"),
    JSON.stringify(
      pending.map((x) => proposal(x.number, x.digest)),
      null,
      2,
    ),
  );
  const lines = [
    "## 上游 Issue 测试清单",
    "",
    `跟踪 ${rows.length} 条，关联用例 ${rows.filter((x) => x.target).length} 条，含已关闭待补 ${pending.length} 条。关联和关闭均不代表测试通过。`,
    "",
    "|Issue|状态|用例|本轮变化|",
    "|---|---|---|---|",
  ];
  for (const x of rows) {
    const title = x.title
      .replace(/[\r\n|<>\[\]()*_~#\\`@!&]/g, " ")
      .slice(0, 130);
    lines.push(
      `|[#${x.number}](https://github.com/${upstream}/issues/${x.number}) ${title}|${x.state}|${x.target?.id ?? (x.state === "open" ? "待补" : "未映射")}|${x.changes.join("、") || "—"}|`,
    );
  }
  const report = lines.join("\n") + "\n";
  fs.writeFileSync(file, JSON.stringify(rows, null, 2));
  fs.writeFileSync(join(dir, "pending.json"), JSON.stringify(pending, null, 2));
  fs.writeFileSync(join(dir, "summary.md"), report);
  console.log(report);
  if (env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY, report);
  if (env.GITHUB_OUTPUT)
    fs.appendFileSync(
      env.GITHUB_OUTPUT,
      "checks=" +
        JSON.stringify(checks) +
        "\ntarget=" +
        JSON.stringify(manual ? (issueTarget(manual) ?? null) : null) +
        "\n",
    );
}
if (require.main === module) main();
