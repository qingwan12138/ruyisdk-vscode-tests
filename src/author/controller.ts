import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { archiveAuthor } from "./archive";
import { codex } from "../planner/codex";
import { save } from "../planner/run";
import { authorRequest, generateCode, repairRequest } from "./model";
import { compileSource, filename, freeze, header, induce } from "./guard";
import { inspect, decide, ensureRun, repository } from "./evidence";
import { controlAfter, matchReports } from "./comparison";
import { spec, type Spec } from "./entry";
const root = "reports/p3-author";
const upstream = "ruyisdk/ruyisdk-vscode-extension";
const workflow = "p3-replay.yml";
const read = (f: string) => JSON.parse(fs.readFileSync(f, "utf8"));
const log = (s: string) => console.log(new Date().toISOString(), s);
function run(
  program: "gh" | "git",
  args: string[],
  input?: string,
  env?: NodeJS.ProcessEnv,
) {
  return execFileSync(program, args, {
    input,
    env,
    encoding: "utf8",
    shell: false,
    windowsHide: true,
    timeout: 180000,
    maxBuffer: 64 * 1024 ** 2,
    stdio: ["pipe", "pipe", "pipe"],
  }).trim();
}
const git = (...args: string[]) => run("git", args);
async function retry<T>(action: () => T) {
  for (let attempt = 0; ; attempt++) {
    try {
      return action();
    } catch (e) {
      if (
        attempt >= 3 ||
        !/EOF|network|TLS|HTTP 50[234]|connection|ETIMEDOUT|timed out|timeout/i.test(
          String(e),
        )
      )
        throw e;
      await delay(2500 * 2 ** attempt);
    }
  }
}
const gh = (...args: string[]) => retry(() => run("gh", args));
function propose(
  parent: string,
  base: string,
  folder: string,
  code: string,
  label: string,
) {
  const index = resolve(folder, "candidate.index");
  const isolated = { ...process.env, GIT_INDEX_FILE: index };
  const call = (args: string[], data?: string) =>
    run("git", args, data, isolated);
  try {
    call(["read-tree", base]);
    const blob = call(["hash-object", "-w", "--stdin"], header + code);
    call([
      "update-index",
      "--add",
      "--cacheinfo",
      "100644," + blob + "," + filename,
    ]);
    const tree = call(["write-tree"]);
    const commit = call([
      "commit-tree",
      tree,
      "-p",
      parent,
      "-m",
      "test(p3): S042 isolated candidate · " + label,
    ]);
    assert.equal(
      git("diff", "--no-renames", "--name-only", base, commit),
      filename,
    );
    assert.equal(
      git("ls-tree", commit, "--", filename),
      "100644 blob " + blob + "\t" + filename,
    );
    const patch = (from: string) =>
      git(
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        from,
        commit,
        "--",
        filename,
      ) + "\n";
    fs.writeFileSync(join(folder, "candidate.patch"), patch(base));
    fs.writeFileSync(join(folder, "change.patch"), patch(parent));
    return commit;
  } finally {
    fs.rmSync(index, { force: true });
  }
}
type Action = {
  code: string;
  index: Spec["index"];
  lane: Spec["lane"];
  round: number;
  reason: Spec["reason"];
  retried: boolean;
  repeated: boolean;
};
type Progress = {
  base: string;
  parent: string;
  branch: string;
  action: Action;
  position: number;
  pending?: Spec;
  requested?: boolean;
  run?: string;
  results: ReturnType<typeof inspect>[];
  stop?: string;
};
const repoArgs = ["-R", repository];
async function monitor(runId: string, s: Spec, branch: string) {
  const end = Date.now() + 32 * 60 * 1000;
  do {
    const data = JSON.parse(
      await gh("api", "repos/" + repository + "/actions/runs/" + runId),
    );
    ensureRun(data, s.commit, branch, runId);
    if (data.status === "completed") return data.conclusion as string;
    await delay(14000);
  } while (Date.now() < end);
  throw Error("运行仍未结束，保留检查点后续恢复");
}
async function restoreRequest(state: Progress, s: Spec) {
  const runs = JSON.parse(
    await gh(
      "run",
      "list",
      ...repoArgs,
      "-b",
      state.branch,
      "-w",
      workflow,
      "--commit",
      s.commit,
      "--json",
      "databaseId,headSha",
    ),
  );
  const ids = runs
    .map((r: any) => String(r.databaseId))
    .filter((id: string) => !state.results.some((x) => x.run === id));
  assert.equal(ids.length, 1, "触发结果不确定，禁止盲目重复提交");
  return ids[0] as string;
}
async function download(folder: string, id: string) {
  const target = join(folder, "artifacts");
  if (!fs.existsSync(target)) {
    const temp = target + "-" + randomUUID();
    await gh(
      "run",
      "download",
      id,
      ...repoArgs,
      "-n",
      "p3-generated",
      "-D",
      temp,
    );
    fs.renameSync(temp, target);
  }
  const logFile = join(folder, "actions.log");
  if (!fs.existsSync(logFile))
    fs.writeFileSync(
      logFile,
      await gh("run", "view", id, ...repoArgs, "--log"),
    );
  return target;
}
async function triage(folder: string, s: Progress) {
  const first = s.results.at(-2),
    repeat = s.results.at(-1);
  if (
    first?.status !== "failed" ||
    repeat?.status !== "failed" ||
    first.commit !== repeat.commit ||
    first.error !== repeat.error
  )
    return;
  const data = JSON.parse(
    await gh(
      "api",
      "--paginate",
      "--slurp",
      "repos/" + upstream + "/issues?state=all&per_page=100",
    ),
  ).flat();
  const editor = first.editor && repeat.editor;
  const similar = matchReports(data, editor);
  save(join(folder, "issue-review.json"), {
    first: first.run,
    repeat: repeat.run,
    similar,
    editor,
    distinctHistorical: editor ? [272] : [],
    published: false,
    reviewRequired: true,
  });
  if (!similar.length && editor) {
    fs.writeFileSync(
      join(folder, "draft.md"),
      [
        "# [Bug] RuyiSDK Packages 缺少真实索引中的 editor/ruyisdk-ide",
        "## 问题描述",
        "命令行已列出 editor/ruyisdk-ide，VS Code 的软件包侧栏缺少 editor 分类。首次加载和清除搜索后均可观察到。",
        "## 测试环境",
        "Ubuntu 24.04 x64，VS Code 1.149.0，插件 0.1.9-beta.1，Ruyi 0.55.0，packages-index " +
          first.revision +
          "。",
        "## 复现步骤",
        "1. 在独立环境中更新索引并执行 `ruyi --porcelain list --name-contains ruyisdk-ide`，确认存在 editor 下的包。\n2. 打开 RuyiSDK Packages，记录完整分类。\n3. 搜索 QeMu，换为无结果的关键词，清除搜索后再次查看分类。",
        "## 预期结果",
        "可在侧栏看到真实索引的二进制软件包分类，包括 editor。",
        "## 实际结果",
        first.summary.observed.start.roots.join("、") +
          "。执行清除后仍缺 editor。",
        "## 对照测试与初步分析",
        "两次独立启动均复现。#272 是 board-util/wlink，本次该分类正常。请维护者确认 editor 分类的支持范围。",
        "[类别定义](https://github.com/" +
          upstream +
          "/blob/0.1.9-beta.1/src/ruyi/index.ts#L59-L67) · [包解析](https://github.com/" +
          upstream +
          "/blob/0.1.9-beta.1/src/packages/package.service.ts#L135-L141)",
        "## 测试截图",
        "![初始分类](artifacts/" +
          repeat.folder +
          "/start.png)\n\n![清除搜索](artifacts/" +
          repeat.folder +
          "/restored.png)",
        [first, repeat]
          .map(
            (x) =>
              "[Actions " +
              x.run +
              "](https://github.com/" +
              repository +
              "/actions/runs/" +
              x.run +
              ")",
          )
          .join(" · "),
      ].join("\n\n"),
    );
    return;
  }
  if (!similar.length)
    fs.writeFileSync(
      join(folder, "draft.md"),
      [
        "# [待审核] 混合大小写跨分类搜索未满足预期",
        "## 问题描述",
        "搜索、展开或清除后的列表与实际索引不符。",
        "## 测试环境",
        "Ubuntu 24.04 x64，VS Code 1.149.0，插件 0.1.9-beta.1，Ruyi 0.55.0。",
        "## 复现步骤",
        "搜索含首尾空格的 QeMu，展开 emulator，改搜不存在的词，然后清除。",
        "## 预期结果",
        "命中期间不显示空结果，清除后恢复全部分类。",
        "## 实际结果",
        first.error.replace(/[<>\x60@\[\]]/g, " "),
        "## 对照测试与初步分析",
        "同提交两次独立执行，需复核。",
        "## 测试截图",
        "两次运行的 p3-generated 附件 " + first.run + "、" + repeat.run + "。",
      ].join("\n\n"),
    );
}
async function main() {
  const { values: v } = parseArgs({
    options: {
      changes: { type: "string" },
      execute: { type: "boolean" },
      resume: { type: "string" },
      provider: { type: "string", default: "disabled" },
    },
  });
  assert.ok(!process.env.CI && !process.env.GITHUB_ACTIONS);
  assert.equal(
    git("remote", "get-url", "origin"),
    "https://github.com/" + repository + ".git",
  );
  assert.match(git("branch", "--show-current"), /^codex\/(?!p3-s042-)/);
  const base = v.resume ?? git("rev-parse", "HEAD");
  assert.match(base, /^[a-f0-9]{40}$/);
  assert.equal(git("rev-parse", "HEAD"), base, "请在已冻结的开发提交续跑");
  if (!v.execute) {
    log("安全预检完成，未调用模型或写远端");
    return;
  }
  assert.equal(v.provider, "codex-cli");
  assert.equal(
    git("status", "--porcelain", "--untracked-files=no"),
    "",
    "受信源码存在未提交修改",
  );
  const dir = join(root, base),
    file = join(dir, "state.json");
  fs.mkdirSync(dir, { recursive: true });
  const lock = join(dir, "busy");
  fs.writeFileSync(lock, String(process.pid), { flag: "wx" });
  try {
    let state: Progress;
    if (fs.existsSync(file)) {
      state = read(file);
      assert.equal(state.base, base);
    } else {
      assert.ok(v.changes, "缺少完整变更清单");
      const draft = await generateCode(root, codex, authorRequest(v.changes));
      const original = read("docs/p3-6/author/original.json");
      const code = draft.plan.typescript;
      const audit = compileSource(code);
      const reference = compileSource(original.typescript);
      assert.equal(
        audit.businessHash,
        reference.businessHash,
        "未经审核的业务逻辑变化",
      );
      save(join(dir, "author.json"), draft.plan);
      state = {
        base,
        parent: base,
        branch: "codex/p3-s042-" + base.slice(0, 12),
        action: {
          code,
          index: "live",
          lane: "original",
          round: 0,
          reason: "first",
          retried: false,
          repeated: false,
        },
        position: 0,
        results: [],
      };
      save(file, state);
    }
    assert.equal(state.branch, "codex/p3-s042-" + base.slice(0, 12));
    if (state.stop) {
      log("已复核存档 " + archiveAuthor(base));
      if (state.stop !== "done") process.exitCode = 1;
      log(
        state.stop + " · 已有运行 " + state.results.map((x) => x.run).join(" "),
      );
      return;
    }
    for (; state.position < 12;) {
      const a = state.action,
        n = state.position;
      const label = [a.index, a.lane, a.round, a.reason].join("-");
      assert.ok(
        ["original", "drill"].includes(a.lane) &&
          ["first", "repeat", "repair", "retry"].includes(a.reason) &&
          Number.isInteger(n) &&
          n >= 0 &&
          Number.isInteger(a.round) &&
          a.round >= 0 &&
          a.round <= 3,
      );
      const folder = join(dir, n + "-" + label);
      fs.mkdirSync(folder, { recursive: true });
      const audit = compileSource(a.code);
      const reference = compileSource(
        read("docs/p3-6/author/original.json").typescript,
      );
      assert.equal(audit.businessHash, reference.businessHash);
      assert.equal(audit.assertionHash, reference.assertionHash);
      if (!state.pending) {
        const commit =
          a.reason === "repair" ||
          (a.reason === "first" && (a.index === "live" || a.lane === "drill"))
            ? propose(state.parent, base, folder, a.code, label)
            : state.parent;
        state.pending = spec.parse({
          base,
          commit,
          source: audit.codeHash,
          business: audit.businessHash,
          assertions: audit.assertionHash,
          index: a.index,
          lane: a.lane,
          round: a.round,
          reason: a.reason,
        });
        save(file, state);
      }
      const s = spec.parse(state.pending);
      assert.equal(s.base, base);
      assert.equal(s.index, a.index);
      assert.equal(s.source, audit.codeHash);
      assert.equal(
        git("diff", "--name-only", "--no-renames", base, s.commit),
        filename,
      );
      assert.equal(
        git("show", s.commit + ":" + filename),
        (header + a.code).trim(),
      );
      if (!state.run) {
        if (state.requested) state.run = await restoreRequest(state, s);
        else {
          log(label + " · 只推送 " + filename + " " + s.commit);
          await retry(() =>
            git(
              "-c",
              "http.sslBackend=openssl",
              "-c",
              "http.version=HTTP/1.1",
              "push",
              "origin",
              s.commit + ":refs/heads/" + state.branch,
            ),
          );
          state.requested = true;
          save(file, state);
          const answer = run("gh", [
            "workflow",
            "run",
            workflow,
            ...repoArgs,
            "--ref",
            state.branch,
            "-f",
            "scope=generated",
            "-f",
            "spec=" + JSON.stringify(s),
          ]);
          state.run =
            answer.match(/\/actions\/runs\/(\d+)/)?.[1] ??
            (await restoreRequest(state, s));
        }
        save(file, state);
      }
      const id = state.run;
      assert.match(id, /^\d+$/);
      log(
        label + " · https://github.com/" + repository + "/actions/runs/" + id,
      );
      const result = await monitor(id, s, state.branch);
      const evidence = await download(folder, id);
      const observation = inspect(evidence, s, state.branch, id, result);
      state.results.push(observation);
      const comparison = controlAfter(state.results);
      const next = comparison
        ? "compare"
        : decide(observation, a.round, a.lane, a.retried, a.repeated);
      save(join(folder, "verdict.json"), { ...observation, next, comparison });
      log(
        label +
          " · " +
          observation.status +
          " → " +
          next +
          " " +
          (comparison ?? ""),
      );
      if (comparison) {
        if (a.index === "live") await triage(folder, state);
        state.action = {
          ...a,
          index: comparison,
          reason: "first",
          repeated: false,
          retried: false,
        };
      } else if (next === "repair") {
        const req = repairRequest({
          ...observation.locator!,
          source: a.code,
          round: a.round + 1,
        });
        const generated = await generateCode(root, codex, req, true);
        save(join(folder, "repair.json"), generated.plan);
        freeze(a.code, generated.plan.typescript);
        compileSource(generated.plan.typescript);
        state.action = {
          ...a,
          code: generated.plan.typescript,
          round: a.round + 1,
          reason: "repair",
        };
      } else if (next === "drill") {
        state.action = {
          ...a,
          code: induce(a.code),
          lane: "drill",
          round: 0,
          reason: "first",
          retried: false,
        };
      } else if (next === "retry")
        state.action = { ...a, retried: true, reason: "retry" };
      else if (next === "repeat")
        state.action = { ...a, repeated: true, reason: "repeat" };
      else {
        if (a.lane === "original" && a.index === "live")
          await triage(folder, state);
        state.stop =
          next === "done" &&
          state.results.some((x) => x.index === "live" && x.status === "failed")
            ? "findings"
            : next;
      }
      state.position++;
      state.parent = s.commit;
      delete state.pending;
      delete state.run;
      delete state.requested;
      save(file, state);
      if (state.stop) {
        log("已生成存档 " + archiveAuthor(base));
        if (state.stop !== "done") process.exitCode = 1;
        return;
      }
    }
    throw Error("超过候选运行总预算");
  } finally {
    fs.rmSync(lock, { force: true });
  }
}
if (require.main === module)
  main().catch((e) => {
    console.error(
      String(e)
        .replace(/\?\S*sig=\S+/g, "?[redacted]")
        .slice(0, 750),
    );
    process.exitCode = 2;
  });
