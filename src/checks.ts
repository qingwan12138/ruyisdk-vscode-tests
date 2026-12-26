import "./planner/checks";
import "./explore/checks";
import "./author/checks";
import "./explore/cycleChecks";
import "./source/checks";
import "./accept/checks";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mirrorReady, bashUnavailable } from "./sdk-evidence";
test("mirror requires the exact advertised branch and a live daemon", () => {
  const oid = "c".repeat(40);
  const refs = oid + "\trefs/heads/main";
  assert.ok(mirrorReady(oid, refs, null, null));
  for (const bad of [oid, refs + "2", "b" + refs, ""])
    assert.ok(!mirrorReady(oid, bad, null, null));
  assert.throws(() => mirrorReady(oid, refs, 128, null), /128/);
  assert.throws(() => mirrorReady(oid, refs, null, "SIGTERM"), /SIGTERM/);
});
test("shell isolation checks the launch that the plugin actually performs", () => {
  assert.ok(bashUnavailable(["EACCES", "EACCES", "ENOENT"], 0));
  assert.ok(!bashUnavailable(["EACCES", undefined, "ENOENT"], 0));
  assert.ok(!bashUnavailable(["EACCES", "EPERM", "EACCES"], 0));
  assert.ok(!bashUnavailable(["ENOENT", "ENOENT", "ENOENT"], 127));
  assert.ok(!bashUnavailable([], 0));
});
import { prepareIssue } from "./issue";
import { validate, control } from "./target";
import { select } from "./catalog";
import { category, Blocked } from "./results";
test("targets and historical isolation", () => {
  for (const version of ["latest", "0.1.7", "0.1.8-beta.1"]) {
    validate({ version });
    assert.throws(() => validate({ version }, true));
  }
  validate({ commit: control }, true);
  for (const bad of [
    { commit: "abc" },
    { version: "../abc" },
    { vsix: "a", commit: control },
    { version: "latest", vsix: "a" },
  ])
    assert.throws(() => validate(bad));
});
test("filters and classifications", () => {
  assert.deepEqual(
    select("baseline", {}).map((c) => c.id),
    ["PKG-271", "PKG-272"],
  );
  assert.ok(select("ui", { module: "packages" }).length >= 2);
  assert.equal(select("ui", { case: "PKG-271" }).length, 1);
  assert.throws(() => select("ui", { case: "x" }));
  assert.throws(() => select("ui", { module: "x" }));
  assert.equal(category(new Error("locator")), "script");
  assert.equal(category(new Blocked("precondition")), "blocked");
  assert.equal(category(new Error("TimeoutError")), "environment");
});

import { expectations } from "./ruyi";
test("dynamic oracle and missing targets", () => {
  const rows = expectations(
    JSON.stringify({
      ty: "pkglistoutput-v1",
      category: "board-util",
      name: "wlink",
      vers: [{ semver: "4" }, { semver: "1" }],
    }),
  );
  assert.deepEqual(rows.versions, ["1", "4"]);
  assert.equal(rows.qemu, undefined);
  assert.deepEqual(expectations("").versions, []);
});
test("individual cases preserve group definitions and backend constraints", () => {
  for (const backend of ["real", "fixture"]) {
    const full = select("ui", { backend });
    assert.equal(
      full.some((c) => c.id === "PKG-04"),
      backend === "real",
    );
    assert.equal(
      full.some((c) => c.id === "SDK-07"),
      backend === "fixture",
    );
    for (const c of full) {
      assert.deepEqual(select("ui", { case: c.id, backend }), [c]);
      assert.ok(select("ui", { module: c.module, backend }).includes(c));
    }
  }
});

test("isolated recovery and channel checks require the real backend", () => {
  for (const [mode, ids] of [
    ["recovery", ["PKG-RETRY", "SDK-05"]],
    ["channels", ["SDK-CHANNELS"]],
  ] as const) {
    assert.throws(() => select(mode, { backend: "fixture" }));
    const group = select(mode, { backend: "real" });
    assert.deepEqual(
      group.map((c) => c.id),
      ids,
    );
    for (const c of group)
      assert.deepEqual(select(mode, { backend: "real", case: c.id }), [c]);
  }
});

test("issue export removes only the preview note and preserves attachment order", () => {
  const url =
    "https://github.com/user-attachments/assets/12345678-abcd-1234-abcd-123456789abc";
  const body = "## 问题描述\n\n下载失败。\n\n![图](" + url + ")";
  const note =
    "> 此处仅在测试仓库预览 Issue 正文及图片。四张原图来自[测试证据归档](https://github.com/qingwan12138/ruyisdk-vscode-tests/issues/1)。\r\n\r\n";
  assert.deepEqual(prepareIssue("下载", note + body, 1), {
    title: "下载",
    body,
    links: [url],
  });
  assert.throws(() => prepareIssue("下载", body, 2));
  for (const path of [
    "C:/Users/test.png",
    "../local.png",
    "https://example.org/a.png",
    url + "?token=secret",
  ])
    assert.throws(() => prepareIssue("下载", body.replace(url, path), 1));
  assert.throws(() => prepareIssue("下载", body + "\n证据归档", 1));
  assert.throws(() => prepareIssue("下载", "extra\n" + body, 1));
  assert.equal(prepareIssue("下载", "## 问题描述\n文字", 0).links.length, 0);
});
import { searchStatus } from "./searchStatus";
test("SDK-01: a duplicate at the page boundary cannot prove absence", () => {
  const rows = new Map(
    Array.from({ length: 120 }, (_, i) => [i + 1, "publisher." + i] as const),
  );
  rows.set(51, rows.get(49)!);
  assert.equal(searchStatus(rows, 120, "ruyisdk.target"), "incomplete");
  rows.set(51, "publisher.50");
  assert.equal(searchStatus(rows, 120, "ruyisdk.target"), "absent");
  rows.delete(50);
  rows.set(121, "publisher.49");
  assert.equal(searchStatus(rows, 120, "ruyisdk.target"), "incomplete");
  assert.equal(searchStatus(new Map(), 0, "ruyisdk.target"), "incomplete");
  rows.set(51, "ruyisdk.target-other");
  assert.equal(searchStatus(rows, 120, "ruyisdk.target"), "incomplete");
  rows.set(51, "ruyisdk.target");
  assert.equal(searchStatus(rows, 120, "ruyisdk.target"), "found");
});

test("SDK-07 curl history cannot enter ordinary UI regression", () => {
  assert.deepEqual(
    select("curl", {}).map((c) => c.id),
    ["SDK-07-CURL"],
  );
  assert.throws(() => select("ui", { case: "SDK-07-CURL" }));
  assert.deepEqual(
    select("ui", { module: "sdk", backend: "fixture" })
      .filter((c) => c.id.startsWith("SDK-07"))
      .map((c) => c.id),
    ["SDK-07"],
  );
});

import { upgradeStatus } from "./upgradeHistory";
test("SDK-13: only the exact transient Windows #231 signature is historical", () => {
  const zh = {
    sidebar: "RUYISDK 虚拟环境\n找不到虚拟环境。",
    command: "Ruyi: 管理仓库",
  };
  const mixed = {
    sidebar:
      "RUYISDK 虚拟环境\nNo virtual environments found.\nCreate Virtual Environment",
    command: "没有匹配的命令",
  };
  const sample = { before: zh, live: mixed, restarted: zh, route: "toast" };
  const check = (
    overrides: Partial<typeof sample> = {},
    platform = "win32",
    from = "0.1.5",
    to = "0.1.6-beta.1",
  ) => upgradeStatus({ ...sample, ...overrides }, platform, from, to);
  assert.equal(check(), "known-limit");
  assert.equal(check({ route: "banner" }), "known-limit");
  assert.equal(check({ live: zh }), "passed");
  for (const change of [
    { route: undefined },
    { before: mixed },
    { restarted: mixed },
    { live: { ...mixed, command: "" } },
    { live: { ...mixed, sidebar: "RUYISDK 虚拟环境" } },
  ])
    assert.throws(() => check(change), assert.AssertionError);
  assert.throws(() => check({}, "linux"), assert.AssertionError);
  assert.throws(
    () => check({}, "win32", "0.1.5", "0.1.8"),
    assert.AssertionError,
  );
  assert.throws(() => check({}, "win32", "0.1.4"), assert.AssertionError);
});

import { guideStable } from "./guide";
test("SDK-14 waits for both title and article without accepting a generic page", () => {
  const page = {
    url: "https://ruyisdk.org/en/docs/Package-Manager/installation",
    title: "Installation | RuyiSDK",
    article: "Installation instructions",
    ready: "complete",
  };
  assert.ok(!guideStable(undefined, page, page.url));
  for (const patch of [
    { title: "RuyiSDK" },
    { article: "" },
    { article: "Installation loading" },
    { url: "https://ruyisdk.org/" },
    { ready: "loading" },
  ]) {
    const other = { ...page, ...patch };
    assert.ok(!guideStable(other, page, page.url));
    if (patch.article !== "Installation loading")
      assert.ok(!guideStable(other, other, page.url));
  }
  assert.ok(guideStable(page, page, page.url));
  const canonical = { ...page, url: page.url + "/" };
  assert.ok(guideStable(canonical, canonical, page.url));
  const redirected = { ...page, url: page.url + "/other" };
  assert.ok(!guideStable(redirected, redirected, page.url));
});

import { progress } from "./progress";
import { canRetry, runWithRetry, releaseChecks } from "./limits";
import { mkdtempSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("download output requires an actual curl or JSON measurement", () => {
  const row = {
    ty: "downloadprogress-v1",
    progress_bytes: 46,
    total_bytes: 100,
  };
  assert.equal(progress(JSON.stringify(row), false), "46% 46/100 B");
  assert.equal(
    progress(JSON.stringify({ ...row, total_bytes: null }), false),
    "46 B",
  );
  assert.equal(progress("46 1.9M 46 972k 0 0", true), "46% (curl)");
  assert.equal(progress("46 1.9M 46 972k 0 0", false), undefined);
  assert.equal(progress("downloading", false), undefined);
});
test("one retry only for proven release rate limits; keep both attempts", async () => {
  const c = {
    id: "SDK-06",
    status: "blocked",
    error: "TimeoutError: 未定位到通知 /A new version of Ruyi is available/",
    actual: {
      upstream: "Failed to fetch GitHub releases: rate limit exceeded",
    },
  };
  const report = {
    cases: [c],
    runnerExit: 1,
    exitCode: 2,
    failureKind: "blocked",
  };
  for (const id of releaseChecks)
    assert.ok(
      canRetry([
        {
          ...report,
          cases: [
            {
              ...c,
              id,
              error:
                id === "SDK-11"
                  ? "Error: Failed to fetch GitHub releases: rate limit exceeded"
                  : c.error,
            },
          ],
        },
      ]),
    );
  for (const change of [
    { error: "unrelated timeout" },
    { status: "failed" },
    { id: "SDK-08" },
    { actual: { upstream: "Failed to fetch GitHub releases: Forbidden" } },
  ])
    assert.ok(!canRetry([{ ...report, cases: [{ ...c, ...change }] }]));
  assert.ok(!canRetry([{ ...report, cleanupError: "failed" }]));
  assert.ok(!canRetry([{ ...report, cases: [c, { status: "failed" }] }]));
  const root = mkdtempSync(join(tmpdir(), "sdk-retry-"));
  try {
    const file = join(root, "simulate.cjs");
    writeFileSync(
      file,
      "const fs=require('fs');const dir=__dirname+'/p1-'+process.env.P1_ATTEMPT;fs.mkdirSync(dir);fs.writeFileSync(dir+'/report.json'," +
        JSON.stringify(JSON.stringify(report)) +
        ");process.exitCode=2;",
    );
    assert.equal(await runWithRetry(file, ["setup"], root, 1), 2);
    assert.ok(existsSync(join(root, "p1-1", "attempt-1.json")));
    assert.ok(existsSync(join(root, "p1-2", "report.json")));
    assert.ok(!existsSync(join(root, "p1-3")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

import { manual, summarize } from "./manual";
import { readdirSync } from "node:fs";

import { draft } from "./draft";

test("52 manual mappings require every backend and separate Windows evidence", () => {
  const results: Record<string, string> = {};
  for (const [job, backend] of [
    ["fixture", "fixture"],
    ["real", "real"],
  ]) {
    for (const mode of backend === "fixture"
      ? ["setup", "ui", "upgrade"]
      : ["ui", "cli", "channels", "offline", "recovery"]) {
      for (const c of select(mode, { backend }))
        results[job + "/" + mode + "/" + c.id] = "passed";
    }
  }
  assert.equal(Object.keys(manual).length, 52);
  assert.equal(summarize(results).counts["通过"], 41);
  assert.equal(
    summarize(results, ["passed", "known-limit", "known-limit"]).counts[
      "已知限制"
    ],
    1,
  );
  results["real/ui/SDK-DOWNLOAD"] = "failed";
  results["fixture/ui/SDK-16"] = "blocked";
  results["real/ui/PKG-271"] = "not-run";
  assert.deepEqual(summarize(results).counts, {
    通过: 37,
    断言失败: 2,
    阻塞或异常: 1,
    证据不全: 12,
  });
});
test("draft only for failed assertions with a safe ID", () => {
  const dir = mkdtempSync(join(tmpdir(), "p15-"));
  try {
    for (const [id, status] of [
      ["SDK-01", "blocked"],
      ["../SDK-02", "failed"],
      ["SDK-03", "failed"],
    ]) {
      draft(
        dir,
        "report.json",
        {
          backend: "fixture",
          platform: "linux",
          mode: "ui",
          source: "test",
          expectedCode: "test",
        },
        { id, status, steps: "操作", expected: "预期" },
        "test",
      );
    }
    assert.deepEqual(readdirSync(dir), ["draft-SDK-03.md"]);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

import { shouldMove } from "./network";
test("anonymous quota cannot suppress final execution or turn failures into retries", () => {
  assert.equal(shouldMove(1, 0, 1), true);
  assert.equal(shouldMove(1, 1, 2), true);
  for (const value of [2, null, undefined, -1, NaN, "0"])
    assert.equal(shouldMove(1, value, 2), false);
  assert.equal(shouldMove(2, 0, 2), false);
  for (const status of ["failed", "blocked"]) {
    assert.equal(
      canRetry([
        {
          runnerExit: 1,
          exitCode: 2,
          failureKind: "blocked",
          cases: [
            {
              id: "SDK-11",
              status,
              error:
                status === "failed"
                  ? "Failed to fetch GitHub releases: rate limit exceeded"
                  : "missing Outdated",
            },
          ],
        },
      ]),
      false,
    );
  }
});
import { plan, versions, probe } from "./discover";
import { classify } from "./analyze";
test("discovery excludes drafts and superseded previews, orders by publication", () => {
  const row = (
    tag_name: string,
    day: number,
    prerelease = false,
    draft = false,
  ) => ({
    tag_name,
    prerelease,
    draft,
    published_at: "2026-12-0" + day + "T10:00:00Z",
  });
  const list = [
    row("0.1.8-beta.1", 2, true),
    row("0.1.7", 1),
    row("0.1.9", 4, false, true),
    row("0.1.8", 3),
  ];
  assert.deepEqual(versions(list), {
    stable: "0.1.8",
    previous: "0.1.7",
    preview: undefined,
  });
  assert.equal(
    versions([...list, row("0.1.9-beta.2", 5, true)]).preview,
    "0.1.9-beta.2",
  );
  assert.throws(() => versions([row("0.1.8", 1, false, true)]));
});
test("first observation, no change, new CLI, preview, developer controls and force", () => {
  const e = versions([
    {
      tag_name: "0.1.8",
      draft: false,
      prerelease: false,
      published_at: "2026-11-13",
    },
  ]);
  const r = {
    stable: "0.55.0",
    previous: "0.54.0",
    preview: "0.56.0-alpha.20261123",
  };
  const p = plan(e, r, {}, "auto");
  assert.ok(p.full);
  assert.deepEqual(
    p.work.map((t) => t.cli),
    [],
  );
  const seen = Object.fromEntries(p.keys.map((k) => [k, "123"]));
  assert.deepEqual(plan(e, r, seen, "auto"), {
    full: false,
    work: [],
    keys: [],
  });
  assert.ok(plan(e, r, seen, "force").full);
  assert.ok(plan({ ...e, stable: "0.1.9" }, r, seen, "auto").full);
  const newer = plan(
    e,
    { stable: "0.56.0", previous: r.stable, preview: undefined },
    seen,
    "auto",
  );
  assert.ok(
    !newer.full &&
      newer.work.some((t) => t.mode === "cli") &&
      newer.work.every((t) => t.backend === "real"),
  );
  const pre = plan({ ...e, preview: "0.1.9-beta.1" }, r, seen, "auto");
  assert.deepEqual(
    pre.work.map((t) => t.id),
    ["HOST", "PKG-271", "PKG-04"],
  );
  const dev = plan(e, r, seen, "dev", control);
  assert.deepEqual(
    dev.work.map((t) => t.id),
    ["PKG-271", "PKG-272", "SDK-DOWNLOAD"],
  );
  assert.ok(dev.work.every((t) => t.ext === control && t.cli === r.stable));
  const compat = plan(e, r, seen, "compat", control, "PKG-04");
  assert.deepEqual(
    compat.work.map((t) => t.id),
    ["PKG-04", "PKG-04"],
  );
  assert.deepEqual(
    [...new Set(compat.work.map((t) => t.cli))],
    [r.stable, r.preview],
  );
  assert.throws(() =>
    probe(e.stable, r.stable, "ui", "fixture", "PKG-04", "invalid"),
  );
});
test("failure classification requires evidence and preserves assertion status", () => {
  const err = (status: string, error: string, id = "SDK-01") =>
    classify({ id, status, error });
  assert.equal(
    err("failed", "无可见下载进度", "SDK-DOWNLOAD"),
    "已知特征 #304",
  );
  assert.equal(err("failed", "总量不一致", "SDK-DOWNLOAD"), "业务断言失败");
  assert.equal(err("environment", "SessionNotCreated"), "启动异常");
  assert.equal(err("script", "ElementNotInteractableError"), "UI 定位异常");
  assert.equal(err("not-run", "curl: (28)"), "网络异常");
  assert.equal(err("blocked", "missing tool"), "前置条件阻塞");
  assert.equal(err("script", "unexpected"), "脚本异常");
});

import { newest } from "./discover";
test("ledger lookup is branch-local and independent of API ordering", () => {
  const item = (id: number, branch = "branch") => ({
    id,
    created_at: "2026-01-0" + id,
    workflow_run: {
      id,
      head_branch: branch,
      repository_id: 1,
      head_repository_id: 1,
    },
  });
  const rows = [
    item(1),
    item(5, "main"),
    item(2),
    item(4),
    { ...item(3), expired: true },
  ];
  assert.equal(newest(rows, "branch", "4").id, 2);
  assert.equal(newest(rows, "other", "4"), undefined);
});
test("an empty wlink query alone cannot establish the historical signature", () => {
  const c = {
    status: "failed",
    id: "PKG-04",
    actual: {
      search: { message: "Searching 'wlink': No results found.", rows: [] },
      before: { rows: ["emulator"] },
    },
  };
  assert.doesNotMatch(classify(c), /#272/);
  assert.match(classify(c, "", true), /#272/);
  c.actual.before.rows.push("board-util");
  assert.doesNotMatch(classify(c, "", true), /#272/);
});

import { describe, scheduleRetries, Finding } from "./analyze";
test("group only proven signatures and keep the original outcomes", () => {
  const row = (
    id: string,
    reason: string,
    backend = "real",
    cli = "0.55.0",
  ): Finding => ({
    task: { id, backend, cli, ext: "0.1.8", name: "test", mode: "ui" },
    status: "failed",
    reason,
    file: "report.json",
  });
  const rows = [
    row("PKG-272", "历史特征 #272"),
    row("PKG-04", "历史特征 #272（CLI 存在、侧栏缺分类、搜索为空）"),
    row("PKG-272", "历史特征 #272", "fixture"),
    row("PKG-272", "历史特征 #272", "real", "0.54.0"),
    row("SDK-03", "业务断言失败"),
    row("SDK-07", "业务断言失败"),
  ];
  assert.equal(scheduleRetries(rows).length, 5);
  assert.equal(rows[1].affectedBy, "PKG-272");
  assert.ok(rows.every((f) => f.status === "failed"));
  assert.deepEqual(describe(rows).known, ["#272"]);
  assert.equal(describe(rows).candidates.length, 2);
  assert.equal(describe(rows).affected, 1);
});
test("a fixture alone cannot establish that a historical issue no longer reproduces", () => {
  const f: Finding = {
    status: "passed",
    reason: "通过",
    file: "report.json",
    task: probe(control, "0.55.0", "ui", "fixture", "PKG-271", "probe-0"),
  };
  assert.deepEqual(describe([f]).clear, []);
  f.task.backend = "real";
  assert.deepEqual(describe([f]).clear, ["#271"]);
  f.status = "environment";
  f.reason = "启动异常";
  assert.equal(describe([f]).environment.length, 1);
  assert.deepEqual(describe([f]).clear, []);
});
import { events, matchIssues } from "./publish";
test("issue review includes closed and open, avoids generic matches", () => {
  const issues = [
    { number: 304, state: "open" as const, title: "下载进度" },
    { number: 272, state: "closed" as const, title: "wlink 搜索" },
  ];
  assert.equal(matchIssues("历史特征 #272", issues)[0].state, "closed");
  assert.equal(matchIssues("已知特征 #304", issues)[0].number, 304);
  assert.deepEqual(matchIssues("业务断言失败", issues), []);
});
test("notifications are scoped and replay safe", () => {
  const row = {
    id: "PKG-04",
    ext: "0.1.8",
    cli: "0.55.0",
    mode: "ui",
    backend: "real",
    status: "failed",
    reason: "业务断言失败",
    repeat: "同类断言再次失败",
    related: [],
  };
  const b = {
    run: "20",
    mode: "dev",
    full: false,
    complete: true,
    rows: [row],
  };
  assert.equal(events(b, []).length, 1);
  assert.deepEqual(events(b, [b]), []);
  const old = { ...b, run: "19" };
  assert.match(
    events({ ...b, rows: [{ ...row, status: "passed", ext: "0.1.9" }] }, [
      old,
    ])[0],
    /疑似修复/,
  );
  assert.equal(
    events({ ...b, rows: [{ ...row, status: "passed" }] }, [old]).length,
    1,
  );
  assert.deepEqual(
    events({ ...b, rows: [{ ...row, status: "passed", cli: "0.54.0" }] }, [
      old,
    ]),
    [],
  );
  const env = { ...row, status: "environment" };
  assert.equal(
    events({ ...b, rows: [env] }, [{ ...old, rows: [env] }]).length,
    1,
  );
  assert.equal(events({ ...b, rows: [], full: true }, []).length, 1);
});
import { reviewAction } from "./publish";
import { formatDraft } from "./draft";
test("open signatures link only, closed signatures require review, weak matches never suppress", () => {
  const open = { number: 304, title: "下载进度", state: "open" as const };
  assert.equal(reviewAction("已知特征 #304", [open]), "linked");
  assert.equal(
    reviewAction("已知特征 #304", [{ ...open, state: "closed" }]),
    "unknown",
  );
  assert.equal(reviewAction("下载进度异常", [open]), "new");
});
test("issue body follows 304 sections and uses recorded evidence", () => {
  const md = formatDraft(
    {
      backend: "real",
      platform: "linux",
      expectedCode: "1.149.0",
      source: "a".repeat(40),
      mode: "ui",
      ruyi: { version: "0.55.0" },
    },
    {
      id: "PKG-272",
      status: "failed",
      steps: "搜索；展开",
      expected: "有结果",
      error: "搜索为空",
    },
    "https://example.org",
    "![截图](test.png)",
  );
  assert.deepEqual(
    md.match(/^## .+$/gm),
    [
      "问题描述",
      "测试环境",
      "复现步骤",
      "预期结果",
      "实际结果",
      "对照测试与初步分析",
      "测试截图",
    ].map((x) => "## " + x),
  );
  assert.match(md, /2\. 搜索\n3\. 展开/);
  assert.match(md, /\| Ruyi \| 0\.55\.0 \|/);
  assert.match(md, /!\[截图\]\(test.png\)/);
});
import { compareResult } from "./publish";
test("P2.7 independently schedules main, stable and preview CLI without repeating recorded combinations", () => {
  const e = { stable: "0.1.8", previous: "0.1.7", preview: undefined };
  const r = { ...e, stable: "0.55.0", preview: "0.56.0-alpha.1" };
  const p = plan(e, r, {}, "auto", control);
  assert.ok(p.full);
  assert.deepEqual(
    p.work.map((t) => t.id),
    ["PKG-271", "PKG-272", "SDK-DOWNLOAD", "SDK-DOWNLOAD"],
  );
  assert.equal(p.work[3].cli, r.preview);
  const seen = Object.fromEntries(p.keys.map((k) => [k, "100"]));
  assert.deepEqual(plan(e, r, seen, "auto", control), {
    full: false,
    keys: [],
    work: [],
  });
  assert.equal(
    plan(e, { ...r, preview: "0.56.0-beta.1" }, seen, "auto", control).work
      .length,
    1,
  );
  assert.equal(plan(e, r, seen, "auto", "a".repeat(40)).work.length, 4);
  assert.equal(plan(e, r, seen, "force", control).work.length, 4);
});
test("closed issues need commit evidence, history remains failed without a notification", () => {
  const reason = "历史特征 #272",
    index = [{ number: 272, state: "closed" as const, title: "wlink" }];
  assert.equal(reviewAction(reason, index, "included"), "recheck");
  assert.equal(reviewAction(reason, index, "unknown"), "unknown");
  assert.equal(reviewAction(reason, index, "absent"), "historical");
  const r = {
    id: "PKG-272",
    ext: "0.1.8",
    cli: "0.55.0",
    mode: "ui",
    backend: "real",
    status: "failed",
    reason,
    repeat: "同类断言再次失败",
    review: "historical" as const,
  };
  const b = { run: "5", mode: "dev", full: false, complete: true, rows: [r] };
  assert.deepEqual(events(b, []), []);
  assert.equal(r.status, "failed");
  assert.match(
    events({ ...b, rows: [{ ...r, review: "recheck" }] }, [])[0],
    /疑似复发/,
  );
  assert.deepEqual(
    events({ ...b, rows: [{ ...r, review: "unknown" }] }, []),
    [],
  );
  const old = { ...b, run: "4", rows: [{ ...r, status: "passed" }] };
  assert.equal(compareResult({ ...r, ext: control }, [old]), undefined);
  assert.equal(compareResult({ ...r, ext: "0.1.7" }, [old]), undefined);
  assert.equal(compareResult({ ...r, backend: "fixture" }, [old]), undefined);
  assert.match(
    events({ ...b, rows: [{ ...r, review: "new" }] }, [old])[0],
    /疑似新增/,
  );
});
import { roots, verifyRefresh, verifyProgress } from "./sdk-evidence";
test("SDK-03 checks empty state, CLI set and exact roots independent of expanded children", () => {
  const originalRoots = roots({
    rows: ["toolchain", "gcc", "emulator"],
    levels: [1, 2, 1],
  });
  const list = ["board-util/wlink", "emulator/qemu", "toolchain/gcc"];
  const data = {
    originalRoots,
    restoredRoots: ["emulator", "toolchain"],
    cliBefore: list,
    cliDisabled: [],
    cliEnabled: list,
    hidden: { rows: [] },
  };
  verifyRefresh(data);
  for (const patch of [
    { restoredRoots: ["toolchain"] },
    { restoredRoots: [...originalRoots, "unexpected"] },
    { hidden: { rows: ["emulator"] } },
    { cliEnabled: list.slice(1) },
    { cliDisabled: list },
    { originalRoots: [], restoredRoots: [] },
  ])
    assert.throws(() => verifyRefresh({ ...data, ...patch }));
});
test("SDK-07 checks both events, protocol and exact totals, including ordinary curl", () => {
  const data = {
    protocol: "curl",
    installArgs: ["install", "gcc-upstream"],
    indexBytes: 2086666,
    expectedTotal: "1.99 MiB",
    totals: ["1.99 MiB", "1.99 MiB"],
    events: [{ line: "25 1.9M 25 512k" }, { line: "50 1.9M 50 1024k" }],
  };
  verifyProgress(data);
  const truncated = { ...data, totals: ["1.9 MiB", "1.9 MiB"] };
  assert.throws(() => verifyProgress(truncated));
  assert.equal(
    classify({ id: "SDK-07", status: "failed", actual: truncated }),
    "下载总量与悬浮提示不一致",
  );
  const json = {
    ...data,
    protocol: "downloadprogress-v1",
    installArgs: ["--porcelain", ...data.installArgs],
    events: [524288, 1048576].map((progress_bytes) => ({
      ty: "downloadprogress-v1",
      progress_bytes,
      total_bytes: 2086666,
    })),
  };
  verifyProgress(json);
  for (const sample of [data, json]) {
    assert.throws(() =>
      verifyProgress({ ...sample, totals: ["1.99 MiB", "1.9 MiB"] }),
    );
    assert.throws(() => verifyProgress({ ...sample, events: [] }));
    assert.throws(() =>
      verifyProgress({
        ...sample,
        installArgs: sample === data ? json.installArgs : data.installArgs,
      }),
    );
  }
});
import { offlineTarget, verifyOfflineInstall } from "./offline";
import { readFileSync } from "node:fs";
test("offline install requires real CLI target, matching failing call and uninstalled package", () => {
  const version = {
    semver: "11.0.0",
    remarks: ["latest"],
    is_installed: false,
    download_size_host_bytes: 128,
  };
  const pkg = {
    category: "emulator",
    name: "qemu-system-riscv-upstream",
    vers: [version],
  };
  const target = offlineTarget([pkg]);
  const call = {
    parent: "/vscode/code",
    binary: "/tmp/ruyi",
    outage: false,
    args: ["install", "emulator/qemu-system-riscv-upstream(==11.0.0)"],
    exit: 1,
  };
  verifyOfflineInstall(target, [call], call.binary, pkg.vers);
  assert.throws(() => offlineTarget([]));
  assert.throws(() =>
    offlineTarget([{ ...pkg, vers: [{ ...version, is_installed: true }] }]),
  );
  assert.throws(() =>
    offlineTarget([
      { ...pkg, vers: [{ ...version, download_size_host_bytes: 0 }] },
    ]),
  );
  for (const patch of [
    { exit: 0 },
    { outage: true },
    { parent: "/shell" },
    { binary: "/other" },
    { args: ["install", "board-util/wlink"] },
  ])
    assert.throws(() =>
      verifyOfflineInstall(
        target,
        [{ ...call, ...patch }],
        call.binary,
        pkg.vers,
      ),
    );
  for (const versions of [
    [],
    [{ ...version, is_installed: true }],
    [{ ...version, semver: "other" }],
  ])
    assert.throws(() =>
      verifyOfflineInstall(target, [call], call.binary, versions),
    );
});
test("both matrices and direct offline group isolate every catalog case once", () => {
  const line = readFileSync(".github/workflows/suite.yml", "utf8")
    .split("\n")
    .find((s) => s.trimStart().startsWith("target: "))!;
  const groups = Array.from(line.matchAll(/'(\[[^']+\])'/g), (m) =>
    (JSON.parse(m[1]) as string[]).filter((t) => t.startsWith("real-offline")),
  ).filter((g) => g.length);
  const expected = select("offline", { backend: "real" }).map(
    (c) => "real-offline-" + c.id,
  );
  assert.deepEqual(groups, [expected, expected, expected]);
});

import { editorText } from "./offline";
test("curl carriage returns become editor line breaks without removing evidence", () => {
  const raw = "head\r\n\r  0  0\rerror\ttext\nend";
  const rendered = editorText(raw);
  assert.equal(rendered, "head\n\n  0  0\nerror\ttext\nend");
  for (const changed of [
    raw.replace("\r  0", "  0"),
    raw.replace("0  0", "0 0"),
    raw.replace("error", ""),
    raw.replace("end", "END"),
  ])
    assert.notEqual(editorText(changed), rendered);
});

import { queue as p3queue, key as p3key, clipped } from "./p3";
test("P3 backfills releases in publication order, excluding drafts and duplicates", () => {
  const rows = [
    "0.1.8",
    "0.1.9-beta.1",
    "0.1.9-beta.2",
    "0.1.9",
    "0.2.0-beta.1",
    "0.2.0",
  ].map((tag_name, i) => ({
    tag_name,
    published_at: new Date(1000 * i).toISOString(),
    prerelease: tag_name.includes("-"),
    draft: i === 5,
    body: "",
    assets: [],
  }));
  const input = [...rows, rows[2]].reverse();
  assert.deepEqual(
    p3queue(input, "0.1.8").map((p) => [
      p.stable.tag_name,
      p.target.tag_name,
      p.previous?.tag_name,
    ]),
    [
      ["0.1.8", "0.1.9-beta.1", undefined],
      ["0.1.8", "0.1.9-beta.2", "0.1.9-beta.1"],
      ["0.1.8", "0.1.9", undefined],
      ["0.1.9", "0.2.0-beta.1", undefined],
    ],
  );
  assert.equal(p3queue(input, "0.1.8", "0.1.9-beta.1").length, 1);
  assert.throws(() => p3queue(input, "0.1.7"));
});
test("P3 invalidates cached comparisons on every identity field", () => {
  const args = ["a", "b", "digest", "cli", "policy", "prev"] as const;
  const id = p3key(...args);
  assert.equal(id, p3key(...args));
  for (let i = 0; i < args.length; i++) {
    const changed: [string, string, string, string, string, string] = [...args];
    changed[i] += "!";
    assert.notEqual(id, p3key(...changed));
  }
});
test("P3 flags clipped source, including multibyte text", () => {
  assert.deepEqual(clipped("abc", 3), { patch: "abc", truncated: false });
  assert.equal(clipped("测试", 3).truncated, true);
  assert.equal(clipped("abcdef", 2).patch, "ab");
});

import { TransferWatch, idleMs, maxTransferMs } from "./transferWatch";
import { appendFileSync } from "node:fs";
const sample = (n: number) =>
  JSON.stringify({
    ty: "downloadprogress-v1",
    progress_bytes: n,
    total_bytes: 100,
  });
test("slow transfer can cross 265 seconds but cannot exceed total limit", () => {
  const dir = mkdtempSync(join(tmpdir(), "slow-")),
    file = join(dir, "stderr");
  try {
    const watch = new TransferWatch();
    for (const t of [10000, 200000, 300000, 500000]) {
      appendFileSync(file, sample(t / 10000) + "\n");
      watch.poll(file, t);
    }
    assert.equal(watch.bytes, 50);
    appendFileSync(file, sample(90) + "\n");
    assert.throws(() => watch.poll(file, maxTransferMs), /总时限/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
test("duplicate, regressing, malformed or incomplete samples cannot extend idle time", () => {
  const dir = mkdtempSync(join(tmpdir(), "idle-")),
    file = join(dir, "stderr");
  try {
    const watch = new TransferWatch();
    assert.throws(() => new TransferWatch().poll(file, idleMs), {
      name: "TimeoutError",
    });
    writeFileSync(file, sample(40) + "\n");
    watch.poll(file, 100);
    appendFileSync(
      file,
      [sample(40), sample(10), "{bad", sample(50)].join("\n"),
    );
    watch.poll(file, idleMs);
    assert.equal(watch.bytes, 40);
    assert.throws(() => watch.poll(file, 100 + idleMs), /未增长/);
    appendFileSync(file, "\n");
    const completed = new TransferWatch();
    appendFileSync(file, sample(100) + "\n");
    completed.poll(file, 200);
    assert.throws(() => completed.poll(file, 200 + idleMs), /未收到安装结果/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

import { realPlatform } from "./ruyi";
test("real CLI assets follow OS and CPU, not CPU alone", () => {
  assert.equal(realPlatform("linux", "x64"), "amd64");
  assert.equal(realPlatform("linux", "arm64"), "arm64");
  assert.equal(realPlatform("darwin", "arm64"), "wheel");
  for (const [platform, arch] of [
    ["darwin", "x64"],
    ["linux", "riscv64"],
    ["win32", "arm64"],
  ])
    assert.throws(() => realPlatform(platform, arch), Blocked);
});

test("macOS toolchain remains explicit and independent of wlink regressions", () => {
  assert.ok(!select("ui", { backend: "real" }).some((c) => c.id === "PKG-MAC"));
  assert.equal(
    select("ui", { case: "PKG-MAC", backend: "real" })[0].id,
    "PKG-MAC",
  );
  assert.ok(select("ui", { backend: "real" }).some((c) => c.id === "PKG-04"));
});

import { downloadTarget } from "./downloadTarget";
function transferRow(name: string, host: string, mb: number) {
  return {
    ty: "pkglistoutput-v1",
    category: "toolchain",
    name,
    vers: [
      {
        semver: "1.2.3",
        remarks: ["latest"],
        is_installed: false,
        is_downloaded: false,
        download_size_host_bytes: mb * 1024 * 1024,
        pm: { metadata: { desc: name }, binary: [{ host }] },
      },
    ],
  };
}
test("download choice preserves eligible QEMU and selects a real host binary on ARM", () => {
  const q = {
    ...transferRow("qemu-system-riscv-upstream", "x86_64", 92),
    category: "emulator",
  };
  const small = transferRow("small", "aarch64", 41),
    big = transferRow("big", "linux/aarch64", 190);
  const list = [big, q, small, transferRow("x64", "x86_64", 38)];
  assert.equal(downloadTarget(list, "x64").name, q.name);
  assert.equal(downloadTarget(list, "arm64").name, small.name);
  assert.equal(downloadTarget([...list].reverse(), "arm64").name, small.name);
  small.vers[0].is_downloaded = true;
  assert.equal(downloadTarget(list, "arm64").name, big.name);
});
test("missing native artifacts, stale or cached packages cannot satisfy a progress test", () => {
  const row = () => transferRow("candidate", "aarch64", 40);
  const invalid = [row(), row(), row(), row(), row(), row(), row(), row()];
  invalid[0].vers[0].remarks.push("no-binary-for-current-host");
  invalid[1].vers[0].is_installed = true;
  invalid[2].vers[0].is_downloaded = true;
  invalid[3].vers[0].remarks = [];
  invalid[4].vers[0].pm.metadata.desc = "";
  invalid[5].vers[0].download_size_host_bytes = 0;
  invalid[6].category = "source";
  invalid[7].vers[0].pm.binary = [];
  invalid.push(
    transferRow("tiny", "aarch64", 1),
    transferRow("mac", "darwin/aarch64", 40),
  );
  assert.throws(() => downloadTarget(invalid, "arm64"), Blocked);
  assert.throws(() => downloadTarget([row()], "riscv64"), Blocked);
});
import { releasesFor } from "./discover";
import { platform } from "./monitor";
const extHistory = {
  stable: "0.1.8",
  previous: "0.1.7",
  preview: "0.1.9-beta.1",
};
const cliHistory = {
  stable: "0.55.0",
  previous: "0.54.0",
  preview: undefined,
};
test("monitor only dispatches fresh published pairs, never development commits", () => {
  const keys = plan(extHistory, cliHistory, {}, "auto", "a".repeat(40)).keys;
  const targets = releasesFor(extHistory, cliHistory, keys, "auto");
  assert.deepEqual(
    targets.map((t) => [t.baseline, t.version]),
    [
      ["0.1.7", "0.1.8"],
      ["0.1.8", "0.1.9-beta.1"],
    ],
  );
  const seen = Object.fromEntries(keys.map((k) => [k, "12"]));
  assert.deepEqual(
    releasesFor(
      extHistory,
      cliHistory,
      plan(extHistory, cliHistory, seen, "auto").keys,
      "auto",
    ),
    [],
  );
  assert.deepEqual(releasesFor(extHistory, cliHistory, keys, "plan"), []);
  assert.deepEqual(
    releasesFor(extHistory, cliHistory, ["main/sha/0.55.0"], "auto"),
    [],
  );
});
test("manual monitor selects leading preview, honors stable and rejects unknown versions", () => {
  assert.equal(
    releasesFor(extHistory, cliHistory, [], "monitor")[0].version,
    extHistory.preview,
  );
  assert.equal(
    releasesFor(extHistory, cliHistory, [], "monitor", "0.1.8")[0].baseline,
    "0.1.7",
  );
  assert.throws(() =>
    releasesFor(extHistory, cliHistory, [], "monitor", "0.0.0"),
  );
});
test("platform evidence rejects missing, duplicated and mismatched green rows", () => {
  const t = releasesFor(extHistory, cliHistory, [], "monitor")[0];
  const id = "macos-15-arm64";
  const cases = ["HOST", "PKG-271", "PKG-MAC"].map((id) => ({
    id,
    mode: id === "HOST" ? "host" : "ui",
    platform: "darwin",
    arch: "arm64",
    extension: t.version,
    ruyi: t.cli,
    status: "passed",
  }));
  const data = { target: id, cases, prepared: true };
  assert.ok(platform(t, id, data).complete);
  assert.equal(platform(t, id, undefined).cases.length, 3);
  for (const bad of [
    { arch: "x64" },
    { extension: "0.1.8" },
    { ruyi: "0.50.0" },
    { id: "HOST" },
    { status: "blocked" },
  ]) {
    const result = platform(t, id, {
      ...data,
      cases: [cases[0], cases[1], { ...cases[2], ...bad }],
    });
    assert.ok(!result.complete);
    assert.ok(result.cases.some((c) => c.status !== "passed"));
  }
});

import { depthPlan } from "./depthPlan";
import { schedule, historyFor, verified } from "./depthReview";
import { trend } from "./trend";
const depth = depthPlan(
  "0.1.9-beta.1",
  "0.1.8",
  "0.55.0",
  "0.56.0-beta.20261217",
);
test("2x2 version matrix uses extended Linux only once and isolates offline cases", () => {
  const tasks = schedule(depth, [
    "ubuntu-24.04",
    "ubuntu-24.04-arm64",
    "macos-15-arm64",
  ]);
  assert.equal(tasks.length, 30);
  assert.equal(tasks.filter((t) => t.id === "VENV-03").length, 2);
  assert.equal(tasks.filter((t) => t.mode === "offline").length, 3);
  assert.equal(
    new Set(tasks.map((t) => t.artifact + "/" + t.id)).size,
    tasks.length,
  );
  assert.throws(() => depthPlan("latest", "0.1.8", "0.55.0", "0.56.0"));
  assert.throws(() => depthPlan("0.1.8", "0.1.8", "0.55.0", "0.56.0"));
  assert.throws(() => depthPlan("0.1.8", "0.1.7", "0.55.0", "0.55.0"));
});
test("reject cross-run, cross-platform, simulated and mislabeled version evidence", () => {
  const t = schedule(depth, ["ubuntu-24.04"])[0];
  const r = {
    run: "12",
    revision: "abc",
    platform: "linux",
    arch: "x64",
    mode: t.mode,
    backend: "real",
    version: t.ext,
    requested: { version: t.ext },
    ruyi: { version: t.cli },
    cases: [{ id: t.id }],
  };
  assert.ok(verified(t, r, "12", "abc"));
  for (const bad of [
    { run: "11" },
    { revision: "def" },
    { arch: "arm64" },
    { backend: "fixture" },
    { version: "0.1.8" },
    { ruyi: { version: "0.54.0" } },
    { cases: [] },
  ])
    assert.ok(!verified(t, { ...r, ...bad }, "12", "abc"));
});
test("history excludes current, later, duplicated and unrelated keys", () => {
  const rows = ["1", "2", "2", "3", "4"].map((run) => ({
    run,
    states: { a: run === "1" ? "failed" : "passed" },
  }));
  assert.deepEqual(historyFor("3", rows, "a"), ["passed", "failed"]);
  assert.deepEqual(historyFor("3", rows, "b"), []);
  assert.equal(trend(["failed", "passed"]).changes, 1);
  assert.equal(trend(["blocked", "passed"]).label, "含非业务结果");
  assert.equal(trend(Array(13).fill("passed")).samples, 10);
});

import { fixes } from "./fixes";
test("closed progress issue is historical before PR 306 and requires review if it recurs", () => {
  const index = [{ number: 304, title: "progress", state: "closed" as const }];
  assert.equal(fixes[304], "e4ead036d214189c9dfc2987320b1b0157c4736f");
  assert.equal(reviewAction("已知特征 #304", index, "absent"), "historical");
  assert.equal(reviewAction("已知特征 #304", index, "included"), "recheck");
  assert.equal(reviewAction("已知特征 #304", index, "unknown"), "unknown");
});

import { expand, type Plan } from "./discover";
import { expectedCases, expectedTasks } from "./analyze";
import { missingCases } from "./unified";
const releasePair = { ...cliHistory, preview: "0.56.0-beta.20261217" };
function expandedPlan(seen: Record<string, string>, mode = "auto") {
  const e = extHistory,
    r = releasePair;
  const p: Plan = { ...plan(e, r, seen, mode), e, r, mode, seen };
  expand(p);
  return p;
}
test("beta.1 reported issues are scheduled exactly once and require explicit failure evidence", () => {
  const p = expandedPlan({
    "0.1.8/0.55.0": "1",
    "ruyi-preview/0.1.8/0.56.0-beta.20261217": "2",
  });
  for (const id of [
    "BUILD-307",
    "SDK-308",
    "VENV-309",
    "PKG-310",
    "SDK-311",
    "PKG-312",
    "PKG-313",
  ]) {
    const rows = expectedTasks(p).filter((t) => t.id === id);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].backend, "real");
    assert.equal(rows[0].mode, "ui");
    const marker = "#" + id.split("-")[1];
    const issue = {
      number: Number(marker.slice(1)),
      title: id,
      state: "open" as const,
    };
    assert.deepEqual(matchIssues("已知特征 " + marker, [issue]), [issue]);
    assert.equal(
      classify({ id, status: "failed", error: marker + " reproduced" }),
      "已知特征 " + marker,
    );
    assert.notEqual(
      classify({ id, status: "failed", error: "unrelated" }),
      "已知特征 " + marker,
    );
    assert.notEqual(
      classify({ id, status: "blocked", error: marker + " unavailable" }),
      "已知特征 " + marker,
    );
  }
});
test("a preview alone gets all main cases without mixing pinned controls or comparison pairs", () => {
  const p = expandedPlan({
    "0.1.8/0.55.0": "1",
    "ruyi-preview/0.1.8/0.56.0-beta.20261217": "2",
  });
  assert.ok(p.full);
  assert.deepEqual(
    p.releases?.map((t) => t.version),
    ["0.1.9-beta.1"],
  );
  const cases = expectedTasks(p).flatMap(expectedCases);
  assert.equal(cases.length, 73);
  assert.equal(new Set(cases.map((c) => c.id)).size, 64);
  assert.equal(p.cross?.length, 3);
  assert.ok(cases.some((c) => c.id === "PKG-ABORT"));
  assert.ok(
    !cases.some(
      (c) => c.kind === "upgrade" || c.kind === "curl" || c.id === "PKG-MAC",
    ),
  );
  assert.equal(missingCases(p, []).length, cases.length);
});
test("new CLI alone schedules a real full target independently of development probes", () => {
  const p = expandedPlan({
    "0.1.8/0.55.0": "1",
    "preview/0.1.9-beta.1/0.55.0": "2",
  });
  assert.ok(p.full);
  assert.deepEqual(
    p.releases?.map((t) => t.cli),
    [releasePair.preview],
  );
  assert.equal(expectedTasks(p).flatMap(expectedCases).length, 73);
  const q = expandedPlan(
    Object.fromEntries(
      [...Object.keys(p.seen), ...p.keys].map((k) => [k, "3"]),
    ),
  );
  assert.deepEqual(q.releases, []);
  assert.equal(q.work.length, 0);
  assert.equal(q.full, false);
  const stable = expandedPlan({
    "0.1.8/0.54.0": "1",
    "preview/0.1.9-beta.1/0.54.0": "2",
  });
  assert.ok(stable.releases?.some((t) => t.cli === "0.55.0"));
});
test("concurrent release jobs cannot share an artifact or an execution key", () => {
  const p = expandedPlan({});
  assert.equal(p.releases?.length, 3);
  const tasks = expectedTasks(p);
  const ids = tasks.flatMap((t) =>
    expectedCases(t).map((c) => [t.name, t.backend, t.mode, c.id].join("/")),
  );
  assert.equal(ids.length, 219);
  assert.equal(new Set(ids).size, ids.length);
  const pairs = [...p.releases!, ...p.cross!].map(
    (t) => t.version + "/" + t.cli,
  );
  assert.equal(new Set(pairs).size, pairs.length);
});
test("release platform profile requires all cases even when a green smoke subset is present", () => {
  const data = {
    target: "ubuntu-24.04",
    prepared: true,
    cases: ["HOST", "PKG-271", "CLI-PKG", "PKG-04"].map((id) => ({
      id,
      status: "passed",
      arch: "x64",
      platform: "linux",
      mode: id === "HOST" ? "host" : id === "CLI-PKG" ? "cli" : "ui",
      extension: extHistory.preview,
      ruyi: cliHistory.stable,
    })),
  };
  const t = releasesFor(extHistory, cliHistory, [], "monitor")[0];
  assert.equal(platform(t, data.target, data).complete, true);
  assert.equal(platform(t, data.target, data, true).complete, false);
  assert.equal(
    platform(t, data.target, data, true).cases.filter(
      (c) => c.status === "not-run",
    ).length,
    6,
  );
});
import { directory, mirrorURL } from "./iscas";
test("ISCAS uses explicit tags and semantic order, not latest aliases or lexical order", () => {
  assert.deepEqual(
    directory(
      '<a href="latest/"><a href="0.9.0/"><a href="0.55.0/"><a href="0.55.0/">',
    ),
    ["0.55.0", "0.9.0"],
  );
  assert.throws(() => directory("<html>unavailable</html>"));
  assert.throws(() => mirrorURL("../latest", "amd64"));
  assert.throws(() => mirrorURL("0.55.0", "wheel"));
  assert.equal(
    mirrorURL("0.56.0-beta.20261217", "arm64"),
    "https://mirror.iscas.ac.cn/ruyisdk/ruyi/tags/0.56.0-beta.20261217/ruyi-0.56.0-beta.20261217.arm64",
  );
});
import { scan, issueNumber, issueTarget } from "./issueQueue";
test("issue queue handles unlabelled author bugs, labels, pins, PRs and repeats", () => {
  const issue = {
    number: 313,
    title: "包树",
    body: "https://github.com/user-attachments/assets/example",
    state: "open",
    user: { login: "other" },
    labels: [],
    comments: 0,
    updated_at: "t",
  };
  const items = [
    issue,
    { ...issue, number: 600, user: { login: "qingwan12138" } },
    { ...issue, number: 601, labels: [{ name: "Bug" }] },
    { ...issue, number: 602 },
    { ...issue, number: 603, pull_request: {} },
    { ...issue, number: 604 },
    issue,
  ];
  const first = scan(items, [], 602, () => []);
  assert.deepEqual(
    first.map((r) => r.number),
    [602, 601, 600, 313],
  );
  assert.equal(first.at(-1)?.target?.id, "PKG-313");
  assert.equal(first.at(-1)?.attachments.length, 1);
  assert.ok(
    scan(items, first, undefined, () => []).every((x) => !x.changes.length),
  );
  assert.throws(() => scan(items, [], 603, () => []));
  assert.throws(() => issueNumber("312; exit 1"));
  assert.equal(issueNumber("#312"), 312);
  assert.equal(issueTarget(312)?.backend, "real");
  assert.equal(issueTarget(888), undefined);
});
test("issue closing and reopening update the same record without treating it as a pass", () => {
  const base = {
    number: 308,
    title: "标题",
    body: "",
    state: "open",
    user: null,
    labels: [],
    comments: 1,
    updated_at: "t",
  };
  const notes = () => [{ id: 1, body: "comment", user: null, updated_at: "t" }];
  const one = scan([base], [], undefined, notes);
  const closed = scan([{ ...base, state: "closed" }], one, undefined, () => {
    throw Error("unchanged");
  });
  assert.deepEqual(closed[0].changes, ["已关闭"]);
  const again = scan(
    [{ ...base, body: "new", updated_at: "u" }],
    closed,
    undefined,
    notes,
  );
  assert.deepEqual(again[0].changes, ["重新打开", "内容更新"]);
  assert.throws(() => scan([base], [], undefined, () => []));
});

import { proposal, receipt, verdict as issueVerdict } from "./issueAudit";
import { rechecks } from "./issueQueue";
import { fullProfile } from "./platformPlan";
test("platform profiles keep all applicable real cases and explain exclusions", () => {
  for (const [id, n] of [
    ["ubuntu-24.04-arm64", 49],
    ["arch", 45],
    ["macos-15-arm64", 26],
  ] as const) {
    const p = fullProfile(id);
    assert.equal(new Set(p.entries).size, n);
    assert.ok(p.excluded.every((x) => x.reason));
    assert.ok(!p.entries.includes("ui:BETA-COUNT"));
  }
});
test("Issue event persists through scans until verified, without executing ticket text", () => {
  const item = {
    number: 295,
    state: "open",
    body: "run arbitrary code",
    title: "test",
    labels: [],
    updated_at: "test",
    user: null,
    comments: 0,
  };
  const one = scan([item], [], undefined, () => []);
  assert.deepEqual(rechecks(one, []), []);
  const closed = { ...item, state: "closed" };
  const updated = scan([closed], one, undefined, () => []);
  const next = scan([closed], updated, undefined, () => []);
  const [check] = rechecks(next, []);
  assert.equal(check.id, "VENV-05");
  const hash = "a".repeat(64);
  const r = {
    mode: "ui",
    run: "1",
    backend: "real",
    version: "0.1.9",
    requested: { version: "latest", case: check.id },
    cases: [{ id: check.id, status: "passed", actual: { multi: [{}, {}] } }],
    exitCode: 0,
    ruyi: { version: "0.55.0", sha256: hash, expected: "sha256:" + hash },
  };
  const read = () => receipt(check, [r], [], "1", "latest", "0.55.0");
  assert.equal(read().status, "passed");
  assert.deepEqual(rechecks(next, [read()]), []);
  r.ruyi.sha256 = "b".repeat(64);
  assert.equal(read().status, "unverified");
  assert.equal(rechecks(next, [read()]).length, 1);
  assert.equal(proposal(42, hash).executable, false);
  assert.throws(() => proposal(42, "sh"));
  assert.equal(issueVerdict("failed", "passed"), "疑似回归");
  assert.equal(issueVerdict("passed", "failed"), "疑似修复");
  assert.equal(issueVerdict("blocked", "passed"), "待复验");
});

import { issueRoute } from "./issueRoute";
test("only SDK-308 enters the palette probe, including during offline and fixture suites", () => {
  for (const id of ["BUILD-01", "BUILD-02", "PKG-03"])
    assert.equal(issueRoute(id), "install");
  assert.equal(issueRoute("SDK-308"), "palette");
  assert.equal(issueRoute("SDK-311"), undefined);
});

import { markerEvidence } from "./issueAudit";
test("news cache proof requires the intended path and both distinct local markers", () => {
  const markers = { zh_CN: "c".repeat(32), en_US: "e".repeat(32) };
  const a = {
    ...markers,
    cacheProbe: { path: "Library/Caches/ruyi/repos/ruyisdk/news", markers },
  };
  assert.ok(markerEvidence(a, "Library/Caches"));
  assert.ok(!markerEvidence(a, "isolated-news-cache"));
  assert.ok(!markerEvidence({ ...a, en_US: a.zh_CN }, "Library/Caches"));
  assert.ok(!markerEvidence(undefined, "Library/Caches"));
});

test("both schedules independent full plans, without duplicating the two baseline pairs", () => {
  const e = extHistory,
    r = releasePair,
    mode = "monitor",
    seen = {};
  const p: Plan = { ...plan(e, r, seen, mode), e, r, mode, seen };
  expand(p, e.preview, "both");
  assert.equal(p.fullPlatforms, true);
  assert.deepEqual(
    p.releases?.map((t) => t.cli),
    [r.stable, r.preview],
  );
  for (const cli of [r.stable, r.preview]) {
    const work = expectedTasks(p)
      .filter((t) => t.ext === e.preview && t.cli === cli)
      .flatMap((t) =>
        expectedCases(t).map((c) => t.backend + "/" + t.mode + "/" + c.id),
      );
    assert.equal(work.length, 73);
    assert.equal(new Set(work).size, 73);
  }
  assert.equal(p.cross?.length, 2);
  assert.ok(p.cross?.every((x) => x.version === e.stable));
});

import { multiVersionToolchain } from "./ruyi";
test("pick two host-compatible toolchain releases with a latest label", () => {
  const ok = {
    name: "gnu-ruyisdk",
    category: "toolchain",
    vers: [
      { semver: "2", remarks: ["latest"] },
      { semver: "1", remarks: [] },
    ],
  };
  const bad = {
    ...ok,
    name: "gnu-plct",
    vers: [
      ok.vers[0],
      { semver: "1", remarks: ["no-binary-for-current-host"] },
    ],
  };
  assert.throws(() => multiVersionToolchain([bad], "darwin"));
  assert.deepEqual(multiVersionToolchain([bad, ok], "darwin"), {
    name: ok.name,
    latest: "2",
  });
  assert.throws(() => multiVersionToolchain([bad, ok], "linux"));
});

import { resolveHost, networkCodes, type HostAttempt } from "./hostDownload";
test("VS Code resolution retries the same binary once and keeps individual transport errors", async () => {
  const attempt: HostAttempt[] = [];
  const requested: string[] = [];
  const failure = Object.assign(
    new AggregateError([
      Object.assign(Error("user:password@example"), { code: "ETIMEDOUT" }),
      Object.assign(Error("IPv6"), { code: "ENETUNREACH" }),
    ]),
    { code: "ETIMEDOUT" },
  );
  const got = await resolveHost(
    "1.149.0",
    (r) => attempt.push(r),
    async (version) => {
      requested.push(version);
      if (requested.length === 1) throw failure;
      return "code";
    },
    async () => {},
  );
  assert.equal(got, "code");
  assert.deepEqual(requested, ["1.149.0", "1.149.0"]);
  assert.deepEqual(
    attempt.map((t) => t.state),
    ["retry", "resolved"],
  );
  assert.deepEqual(attempt[0].codes, ["ETIMEDOUT", "ENETUNREACH"]);
  assert.doesNotMatch(JSON.stringify(attempt), /password|@example/);
  const cycle: any = { cause: failure };
  cycle.errors = [cycle];
  assert.deepEqual(networkCodes(cycle), attempt[0].codes);
  const failed: HostAttempt[] = [];
  await assert.rejects(
    resolveHost(
      "1.149.0",
      (r) => failed.push(r),
      async () => {
        throw failure;
      },
      async () => {},
    ),
    /ETIMEDOUT.*ENETUNREACH/,
  );
  assert.deepEqual(
    failed.map((t) => t.state),
    ["retry", "failed"],
  );
});
test("invalid versions, checksums, authorization errors and UI timeouts never trigger a host retry", async () => {
  for (const x of [
    Error("checksum mismatch"),
    Error("401 unauthorized"),
    Error("timeout"),
    Error("unsupported version"),
    new AggregateError([
      Object.assign(Error(), { code: "ETIMEDOUT" }),
      Object.assign(Error(), { code: "EACCES" }),
    ]),
  ]) {
    let n = 0;
    await assert.rejects(
      resolveHost(
        "1.149.0",
        () => {},
        async () => {
          n++;
          throw x;
        },
        async () => {},
      ),
    );
    assert.equal(n, 1);
  }
});
