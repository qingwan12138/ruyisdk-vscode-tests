import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import semver from "semver";
import { tag } from "./target";
import { inspectMirror } from "./iscas";
import { catalog, select } from "./catalog";

type Release = {
  tag_name: string;
  published_at: string;
  draft: boolean;
  prerelease: boolean;
};
export function versions(rows: Release[]) {
  const list = rows
    .filter((r) => !r.draft && tag.test(r.tag_name) && semver.valid(r.tag_name))
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
  const [current, previous] = list.filter((r) => !r.prerelease);
  assert.ok(current, "缺少正式版");
  const preview = list.find(
    (r) => r.prerelease && semver.gt(r.tag_name, current.tag_name),
  );
  return {
    stable: current.tag_name,
    previous: previous?.tag_name,
    preview: preview?.tag_name,
  };
}
export type Versions = ReturnType<typeof versions>;
export type Probe = {
  ext: string;
  cli: string;
  mode: string;
  backend: string;
  id: string;
  name: string;
};
export type Ledger = Record<string, string>;
export function probe(
  ext: string,
  cli: string,
  mode: string,
  backend: string,
  id: string,
  name: string,
): Probe {
  assert.ok(
    (tag.test(ext) || /^[a-f0-9]{40}$/.test(ext)) &&
      tag.test(cli) &&
      ["fixture", "real"].includes(backend),
  );
  const cases = select(mode, {
    backend,
    ...(id &&
    catalog.some(
      (c) =>
        c.id === id &&
        c.module === "explore" &&
        "backend" in c &&
        c.backend === backend,
    )
      ? { module: "explore" }
      : {}),
  });
  assert.ok(!id || cases.some((c) => c.id === id), "用例不适用该后端 " + id);
  return { ext, cli, mode, backend, id, name };
}
export function plan(
  e: Versions,
  r: Versions,
  seen: Ledger,
  mode: string,
  dev?: string,
  focus?: string,
) {
  const work: Probe[] = [];
  const keys: string[] = [];
  const fresh = (key: string) => mode === "force" || !seen[key];
  const pair = e.stable + "/" + r.stable;
  const full =
    mode === "force" ||
    (fresh(pair) &&
      !Object.keys(seen).some((k) => k.startsWith(e.stable + "/")));
  const add = (
    ext: string,
    cli: string,
    id: string,
    kind = "ui",
    backend = "real",
  ) => work.push(probe(ext, cli, kind, backend, id, "probe-" + work.length));
  const core = (ext: string, cli: string) => {
    add(ext, cli, "HOST", "host");
    add(ext, cli, "PKG-271", "ui", "fixture");
    add(ext, cli, "PKG-04");
  };
  if (mode === "core") {
    core(
      process.env.VERSION && process.env.VERSION !== "latest"
        ? process.env.VERSION
        : e.stable,
      process.env.RUYI==="both" ? r.stable : process.env.RUYI || r.stable,
    );
    return { full: false, work, keys };
  }
  if (mode === "dev" || mode === "compat") {
    assert.ok(dev);
    if (mode === "dev") {
      for (const id of ["PKG-271", "PKG-272", "SDK-DOWNLOAD"])
        add(dev, r.stable, id);
    } else {
      const id = focus || "SDK-DOWNLOAD";
      assert.ok(r.preview, "当前没有领先于正式版的 CLI 预发行版");
      for (const cli of [r.stable, r.preview]) add(dev, cli, id);
    }
    return { full: false, work, keys };
  }
  if (fresh(pair)) {
    keys.push(pair);
    if (!full) {
      add(e.stable, r.stable, "", "cli");
      add(e.stable, r.stable, "HOST", "host");
      add(e.stable, r.stable, "PKG-04");
      add(e.stable, r.stable, "SDK-DOWNLOAD");
    }
  }

  if (dev) {
    const key = "main/" + dev + "/" + r.stable;
    if (fresh(key)) {
      keys.push(key);
      for (const id of ["PKG-271", "PKG-272", "SDK-DOWNLOAD"])
        add(dev, r.stable, id);
    }
    if (r.preview) {
      const key = "cli-preview/" + dev + "/" + r.preview;
      if (fresh(key)) {
        keys.push(key);
        add(dev, r.preview, "SDK-DOWNLOAD");
      }
    }
  }
  if (e.preview) {
    const key = "preview/" + e.preview + "/" + r.stable;
    if (fresh(key)) {
      keys.push(key);
      core(e.preview, r.stable);
    }
  }
  return { full, work, keys };
}
function gh(...args: string[]) {
  return execFileSync(process.env.RUYI_TEST_GH || "gh", args, {
    encoding: "utf8",
    maxBuffer: 16000000,
    timeout: 90000,
  });
}
export function output(name: string, value: unknown) {
  const line = name + "=" + JSON.stringify(value);
  if (process.env.GITHUB_OUTPUT)
    fs.appendFileSync(process.env.GITHUB_OUTPUT, line + "\n");
}
export function summary(s: string) {
  console.log(s);
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, s + "\n\n");
}
export function newest(items: any[], branch: string, run: string | undefined) {
  return items
    .filter(
      (a) =>
        !a.expired &&
        a.workflow_run?.head_branch === branch &&
        String(a.workflow_run.id) !== run &&
        a.workflow_run.head_repository_id === a.workflow_run.repository_id,
    )
    .sort(
      (a, b) =>
        Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id,
    )[0];
}
function load(): Ledger {
  const {
    GITHUB_REPOSITORY: repo,
    GITHUB_REF_NAME: branch,
    GITHUB_RUN_ID: run,
  } = process.env;
  if (!repo || !branch) return {};
  const pages = JSON.parse(
    gh(
      "api",
      "--paginate",
      "--slurp",
      "repos/" + repo + "/actions/artifacts?name=p2-ledger&per_page=100",
    ),
  );
  const last = newest(
    pages.flatMap((page: any) => page.artifacts),
    branch,
    run,
  );
  if (!last) return {};
  gh(
    "run",
    "download",
    String(last.workflow_run.id),
    "-n",
    "p2-ledger",
    "-D",
    "previous",
  );
  const state = JSON.parse(fs.readFileSync("previous/ledger.json", "utf8"));
  assert.ok(state && typeof state === "object" && !Array.isArray(state));
  assert.ok(
    Object.values(state).every((v) => typeof v === "string" && /^\d+$/.test(v)),
    "无效的版本运行记录",
  );
  return state;
}
export function releasesFor(
  e: Versions,
  r: Versions,
  keys: string[],
  mode: string,
  requested?: string,
  cli?: string,
) {
  const result: {
    version: string;
    baseline: string;
    cli: string;
    key: string;
  }[] = [];
  if (!["auto", "force", "monitor"].includes(mode)) return result;
  const manual = mode === "monitor";
  const target =
    requested && requested !== "latest" ? requested : e.preview || e.stable;
  for (const version of [e.stable, e.preview]) {
    if (!version) continue;
    const stable = version === e.stable;
    const key = (stable ? "" : "preview/") + version + "/" + r.stable;
    if (manual ? target !== version : !keys.includes(key)) continue;
    const baseline = stable ? e.previous : e.stable;
    assert.ok(baseline, "缺少上一正式版");
    result.push({
      version,
      baseline,
      cli: manual && cli ? cli : r.stable,
      key,
    });
  }
  assert.ok(!manual || result.length, "monitor 仅支持当前正式版或领先预发行版");
  return result;
}
export type Plan = ReturnType<typeof plan> & {
  e: Versions;
  r: Versions;
  mode: string;
  seen: Ledger;
  releases?: ReturnType<typeof releasesFor>;
  cross?: { version: string; cli: string }[];
  expanded?: boolean;
  fullPlatforms?: boolean;
  mirrors?: ReturnType<typeof inspectMirror>;
};
export function expand(p: Plan, manual?: string, cli?: string) {
  if (!["monitor", "auto", "force", "plan"].includes(p.mode)) return;
  const { e, r } = p;
  const releases = releasesFor(
    e,
    r,
    p.keys,
    p.mode === "plan" ? "auto" : p.mode,
    manual,
    cli,
  );
  p.fullPlatforms = true;
  if (p.mode === "monitor" && cli === "both") {
    assert.ok(r.preview, "需要领先的 Ruyi 测试版");
    const first = releases[0];
    first.cli = r.stable;
    releases.push({
      ...first,
      cli: r.preview,
      key: "ruyi-preview/" + first.version + "/" + r.preview,
    });
  }
  if (p.mode !== "monitor" && r.preview) {
    const key = "ruyi-preview/" + e.stable + "/" + r.preview;
    if (p.mode === "force" || !p.seen[key]) {
      releases.push({
        version: e.stable,
        baseline: e.previous,
        cli: r.preview,
        key,
      });
      p.keys.push(key);
    }
  }
  p.releases = releases;
  p.expanded = true;
  if (!releases.length) return;
  p.full = true;
  p.work = p.work.filter(
    (w) => !releases.some((t) => w.ext === t.version && w.cli === t.cli),
  );
  const cross = new Map<string, { version: string; cli: string }>();
  for (const t of releases) {
    for (const c of catalog.filter((c) => c.module === "explore")) {
      if (!("backend" in c) || !c.backend) throw Error("探索用例缺少后端");
      p.work.push({
        ext: t.version,
        cli: t.cli,
        mode: c.kind,
        id: c.id,
        backend: c.backend,
        name: "extra-" + p.work.length,
      });
    }
    const alternate = [r.preview, r.stable, r.previous].find(
      (v) => v && v !== t.cli,
    );
    for (const version of [t.version, t.baseline])
      for (const other of [t.cli, alternate]) {
        if (
          other &&
          !releases.some((x) => x.version === version && x.cli === other)
        )
          cross.set(version + "/" + other, { version, cli: other });
      }
  }
  p.cross = [...cross.values()];
}
if (require.main === module) {
  const releases = (repo: string) =>
    versions(
      JSON.parse(
        gh(
          "api",
          "repos/ruyisdk/" + repo + "/releases?per_page=100",
          "--jq",
          "map({tag_name,published_at,draft,prerelease})",
        ),
      ),
    );
  const mode = process.env.MODE || "plan";
  const e = releases("ruyisdk-vscode-extension"),
    r = releases("ruyi");
  const dev = !["core", "monitor"].includes(mode)
    ? gh(
        "api",
        "repos/ruyisdk/ruyisdk-vscode-extension/commits/main",
        "--jq",
        ".sha",
      ).trim()
    : undefined;
  const seen = ["compat", "core", "dev", "monitor"].includes(mode)
    ? {}
    : load();
  if (
    mode === "monitor" &&
    (!process.env.VERSION || process.env.VERSION === "latest")
  )
    process.env.VERSION = e.preview || e.stable;
  const p: Plan = {
    ...plan(
      e,
      r,
      seen,
      mode === "monitor" ? "core" : mode,
      dev,
      process.env.CASE_ID,
    ),
    e,
    r,
    mode,
    seen,
  };
  expand(p, process.env.VERSION, process.env.RUYI);
  p.mirrors = inspectMirror(r.stable, r.preview);
  summary(
    p.mirrors
      .map(
        (m) =>
          "ISCAS " + m.channel + " · " + (m.version ?? "—") + " · " + m.status,
      )
      .join("\n\n"),
  );
  summary(
    [
      "### 发行通道与调度范围",
      "|组件|正式版|预发行版|",
      "|---|---|---|",
      "|VS Code 扩展|" + e.stable + "|" + (e.preview ?? "—") + "|",
      "|Ruyi CLI|" + r.stable + "|" + (r.preview ?? "—") + "|",
      "",
      ...(p.releases ?? []).map(
        (t) => "- 全量回归 " + t.version + " × " + t.cli + " · " + t.key,
      ),
      ...(p.cross ?? []).map(
        (t) => "- Ubuntu 交叉核验 " + t.version + " × " + t.cli,
      ),
    ].join("\n"),
  );
  if (mode === "plan") summary("仅预览，未触发用例");
  summary(
    "### 版本发现\n\n插件 " +
      e.stable +
      " · Ruyi " +
      r.stable +
      " · 完整矩阵 " +
      p.full +
      " · 额外任务 " +
      p.work.length +
      "\n\n" +
      (p.keys.join("、") ||
        (p.work.length ? "手动兼容性检查" : "组合已验证，本次不运行测试")),
  );
  output("plan", p);
  if (
    mode === "auto" &&
    !p.full &&
    !p.work.length &&
    process.env.GITHUB_OUTPUT
  ) {
    fs.writeFileSync("ledger.json", JSON.stringify(seen, null, 2));
    summary(
      "版本未变化，未重跑。上次主组合运行编号 " +
        seen[e.stable + "/" + r.stable],
    );
  }
  console.log(JSON.stringify(p, null, 2));
  if (process.env.GITHUB_OUTPUT)
    fs.writeFileSync("plan.json", JSON.stringify(p, null, 2));
}
