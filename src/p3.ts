import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import semver from "semver";
import { tag } from "./target";

const repo = "ruyisdk/ruyisdk-vscode-extension",
  url = "https://github.com/" + repo;
const cache = ".cache/p3-upstream.git",
  out = "reports/p3";
type Release = {
  tag_name: string;
  published_at: string;
  draft: boolean;
  prerelease: boolean;
  body: string | null;
  assets: {
    name: string;
    digest: string | null;
    browser_download_url: string;
  }[];
};
const valid = (s: string) => tag.test(s) && !!semver.valid(s);
export function queue(input: Release[], from: string, to?: string) {
  const rows = [
    ...new Map(
      input
        .filter((r) => !r.draft && valid(r.tag_name))
        .map((r) => [r.tag_name, r]),
    ).values(),
  ].sort(
    (a, b) =>
      a.published_at.localeCompare(b.published_at) ||
      semver.compare(a.tag_name, b.tag_name),
  );
  const start = rows.findIndex((r) => r.tag_name === from),
    end = to ? rows.findIndex((r) => r.tag_name === to) : rows.length - 1;
  assert(
    start >= 0 && !rows[start].prerelease && end >= start,
    "需要已发布的正式基线与按发布时间排序的目标",
  );
  let stable = rows[start],
    preview: Release | undefined;
  return rows.slice(start + 1, end + 1).flatMap((target) => {
    if (target.prerelease && !semver.gt(target.tag_name, stable.tag_name))
      return [];
    const pair = {
      stable,
      target,
      previous: target.prerelease ? preview : undefined,
    };
    if (target.prerelease) preview = target;
    else {
      stable = target;
      preview = undefined;
    }
    return [pair];
  });
}
function run(file: string, ...args: string[]) {
  for (let i = 1; ; i++)
    try {
      return execFileSync(file, args, {
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        timeout: 120000,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (e) {
      if (
        i >= 3 ||
        file !== "git" ||
        !args.includes("fetch") ||
        !/handshake|TLS|timeout|reset|EOF|502|503|504/i.test(String(e))
      )
        throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, i * 1000);
    }
}
const git = (...args: string[]) => run("git", "-C", cache, ...args);
function api(...args: string[]) {
  for (let attempt = 1; ; attempt++)
    try {
      return JSON.parse(run("gh", "api", ...args));
    } catch (e) {
      if (attempt >= 3 || !/EOF|timeout|502|503|504/i.test(String(e))) throw e;
    }
}
export function key(
  base: string,
  target: string,
  digest: string,
  cli: string,
  policy: string,
  previous = "",
) {
  return createHash("sha256")
    .update(JSON.stringify([repo, base, target, digest, cli, policy, previous]))
    .digest("hex");
}
export function clipped(patch: string, limit: number) {
  const truncated = Buffer.byteLength(patch) > limit;
  return {
    patch: truncated ? Buffer.from(patch).subarray(0, limit).toString() : patch,
    truncated,
  };
}
function compare(base: string, target: string, warnings: string[]) {
  const commits = (a: string, b: string) =>
    git("log", "--format=%H%x09%s", a + ".." + b)
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => ({
        sha: line.slice(0, 40),
        subject: line.slice(41),
        url: url + "/commit/" + line.slice(0, 40),
      }));
  const added = commits(base, target),
    removed = commits(target, base);
  const pulls = new Map<number, unknown>();
  const links: Record<string, number[]> = {};
  const all = [...added, ...removed];
  for (let i = 0; i < all.length; i += 20) {
    const batch = all.slice(i, i + 20);
    const fields = batch
      .map(
        ({ sha }, j) =>
          "c" +
          j +
          ':object(oid:"' +
          sha +
          '"){... on Commit{associatedPullRequests(first:25){nodes{number title url} pageInfo{hasNextPage}}}}',
      )
      .join(" ");
    try {
      const result = api(
        "graphql",
        "-f",
        'query={repository(owner:"ruyisdk",name:"ruyisdk-vscode-extension"){' +
          fields +
          "}}",
      ).data.repository;
      batch.forEach(({ sha }, j) => {
        const pr = result["c" + j].associatedPullRequests;
        if (pr.pageInfo.hasNextPage) warnings.push("PR 列表截断 " + sha);
        links[sha] = pr.nodes.map((p: { number: number }) => {
          pulls.set(p.number, p);
          return p.number;
        });
      });
    } catch {
      warnings.push("PR 关联查询失败 " + batch.map((c) => c.sha).join(","));
    }
  }
  const files = git("diff", "--no-renames", "--name-only", "-z", base, target)
    .split("\0")
    .filter(Boolean);
  let budget = 4000000;
  const changes = files.map((path, i) => {
    const patch = git(
      "--literal-pathspecs",
      "diff",
      "--binary",
      "--no-ext-diff",
      "--no-textconv",
      "--no-renames",
      base,
      target,
      "--",
      path,
    );
    const binary = /^GIT binary patch$/m.test(patch);
    const part = clipped(patch, binary ? budget : Math.min(budget, 256000));
    budget = Math.max(0, budget - Buffer.byteLength(part.patch));
    if (part.truncated || /^Binary files /m.test(patch))
      warnings.push("差异截断或二进制文件 " + path);
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    return {
      id: "C" + (i + 1),
      path,
      source:
        url +
        "/blob/" +
        (/^deleted file mode/m.test(patch) ? base : target) +
        "/" +
        encoded,
      module: path.startsWith("src/") ? path.split("/")[1] : "project",
      assessment: "pending",
      binary,
      ...part,
    };
  });
  return {
    base,
    target,
    mergeBase: git("merge-base", base, target).trim(),
    added,
    removed,
    pulls: [...pulls.values()],
    links,
    changes,
  };
}
function save(path: string, data: unknown) {
  fs.writeFileSync(path + ".tmp", JSON.stringify(data, null, 2) + "\n");
  fs.renameSync(path + ".tmp", path);
}
function main() {
  const [from, to, cli = "0.55.0"] = process.argv.slice(2);
  assert(
    from && valid(from) && (!to || valid(to)) && valid(cli),
    "用法 npm run p3:discover -- 正式基线 [截止版本] [CLI版本]",
  );
  const rows: Release[] = api(
    "--paginate",
    "--slurp",
    "repos/" + repo + "/releases?per_page=100",
  ).flat();
  const pairs = queue(rows, from, to);
  fs.mkdirSync(out, { recursive: true });
  if (!fs.existsSync(cache)) run("git", "init", "--bare", cache);
  const names = [...new Set([from, ...pairs.map((p) => p.target.tag_name)])];
  git(
    "fetch",
    "--no-tags",
    url + ".git",
    ...names.map((n) => "+refs/tags/" + n + ":refs/p3/" + n),
  );
  const sha = (r: Release) =>
    git("rev-parse", "--verify", "refs/p3/" + r.tag_name + "^{commit}").trim();
  const cursor = join(out, "cursor-" + from + "-" + cli + ".json");
  const ledger: Record<string, string> = fs.existsSync(cursor)
    ? JSON.parse(fs.readFileSync(cursor, "utf8")).completed
    : {};
  let incomplete = false;
  if (process.env.P3_TARGET_ONLY)
    assert(pairs.some((p) => p.target.tag_name === to));
  for (const { stable, target, previous } of pairs) {
    if (process.env.P3_TARGET_ONLY && target.tag_name !== to) continue;
    const version = target.tag_name,
      base = sha(stable),
      head = sha(target),
      prev = previous ? sha(previous) : "";
    const assets = target.assets.filter((a) => a.name.endsWith(".vsix"));
    const digest = assets.length === 1 ? assets[0].digest : null;
    const id = key(base, head, digest ?? "", cli, "v2", prev);
    const dir = join(out, id),
      file = join(dir, "changes.json");
    if (ledger[version] === id && fs.existsSync(file)) {
      const prior = JSON.parse(fs.readFileSync(file, "utf8"));
      if (prior.id === id && prior.complete && prior.notes === target.body) {
        console.log(version, "已去重", file);
        continue;
      }
    }
    const warnings: string[] = [];
    if (!digest || !/^sha256:[a-f0-9]{64}$/.test(digest))
      warnings.push("缺少唯一 VSIX 或官方 SHA-256");
    if (!target.body?.trim()) warnings.push("发行说明为空");
    const diff = compare(base, head, warnings);
    const incremental = prev ? compare(prev, head, warnings) : undefined;
    const complete = warnings.length === 0;
    fs.mkdirSync(dir, { recursive: true });
    save(file, {
      schemaVersion: 1,
      id,
      repo,
      cli,
      version,
      baseline: stable.tag_name,
      previous: previous?.tag_name,
      published: target.published_at,
      release: url + "/releases/tag/" + version,
      notes: target.body,
      assets,
      complete,
      warnings,
      diff,
      incremental,
    });
    console.log(
      version,
      file,
      JSON.stringify({
        files: diff.changes.length,
        commits: diff.added.length,
        prs: diff.pulls.length,
        warnings,
      }),
    );
    if (complete) ledger[version] = id;
    else {
      delete ledger[version];
      incomplete = true;
    }
    save(cursor, { from, cli, completed: ledger });
  }
  if (incomplete) process.exitCode = 2;
}
if (require.main === module) main();
