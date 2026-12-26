import assert from "node:assert/strict";
import fs from "node:fs";
import { dirname, join } from "node:path";
import { beta, host, preview, stable } from "../explore/protocol";
import { readJson } from "../planner/input";
import { fullProfile } from "../platformPlan";
import { count } from "./data";

// Historical follow-up only. Keep this pair out of the original denominator.
const first = "51888510757";
const commit = "f39e1237218dcaa9e5ff6952dbcefc7b5d3cfc28";
const target = "macos-15-arm64";
const releases = new Map([
  [
    "51893699385",
    {
      cli: stable,
      wheel: "cc5a2070d87eb27823bcf2c7e7b21b55d79439e43adb51098dcb0d4bbaf0dad2",
    },
  ],
  [
    "51893714445",
    {
      cli: preview,
      wheel: "0278f1afd85a2e530ca8de18a3c73eb017e1afa48f27c97609d0a22519bddef5",
    },
  ],
]);
const vsix = "394668711cc02c47f568e20c57f369e5f94e53eea021dbf7c5eda46543300115";

export function macRecheck(ids: string[]) {
  assert.deepEqual(
    [...ids].sort(),
    [...releases.keys()],
    "需要两个指定的 macOS 补测批次",
  );
  const root = join("reports", "p3-actions");
  const matrix = readJson(
    join(root, first, "p2-verdict", "verdict.json"),
  ) as any;
  assert.equal(String(matrix.run), first);
  const { entries } = fullProfile(target);
  assert.equal(entries.length, 26);
  assert.equal(new Set(entries.map((x) => x.split(":")[1])).size, 26);
  return ids.map((run) => {
    const { cli, wheel } = releases.get(run)!;
    const initial = matrix.releases
      .filter((r: any) => r.cli === cli && r.version === beta)
      .flatMap((r: any) => r.platforms.filter((p: any) => p.id === target));
    assert.equal(initial.length, 1);
    assert.deepEqual(
      initial[0].cases.map((c: any) => [c.id, c.status, c.verified]),
      entries.map((x) => [x.split(":")[1], "not-run", false]),
      "首轮计划或首轮状态不同",
    );
    const dir = join(root, run, target);
    const text = (file: string) =>
      fs.readFileSync(join(dir, file), "utf8").trim();
    assert.equal(text("target.txt"), target);
    assert.match(text("os-release"), /^ProductVersion:\s+15\./m);
    for (const file of ["full.txt", "expected.txt"])
      assert.deepEqual(text(file).split(/\r?\n/), entries);
    const summary = readJson(join(dir, "compatibility.json")) as any;
    assert.equal(summary.target, target);
    assert.equal(summary.container, null);
    assert.equal(summary.prepared, true);
    assert.deepEqual(
      summary.cases.map((c: any) => c.mode + ":" + c.id),
      entries,
    );
    const reports = fs.globSync("*/report.json", { cwd: dir }).map((file) => ({
      base: dirname(join(dir, file)),
      r: readJson(join(dir, file)) as any,
    }));
    assert.equal(reports.length, entries.length);
    const cases = entries.map((entry, i) => {
      const [mode, id] = entry.split(":");
      const rows = reports.filter(
        ({ r }) => r.mode === mode && r.requested?.case === id,
      );
      assert.equal(rows.length, 1, "缺少或重复 " + entry);
      const { base, r } = rows[0];
      const s = summary.cases[i];
      assert.deepEqual(
        [
          r.run,
          r.revision,
          r.trial,
          r.attempt,
          r.runner,
          r.platform,
          r.arch,
          r.backend,
        ],
        [run, commit, 1, 1, target, "darwin", "arm64", "real"],
      );
      assert.deepEqual(
        [s.trial, s.platform, s.arch, s.ruyi, s.extension],
        [1, "darwin", "arm64", cli, mode === "cli" ? null : beta],
      );
      assert.deepEqual(
        [r.requested.version, r.requested["ruyi-version"], r.requested.backend],
        [beta, cli, "real"],
      );
      assert.equal(r.cases.length, 1);
      const c = r.cases[0];
      assert.equal(c.id, id);
      const status =
        c.status === "passed" && r.exitCode !== 0
          ? (r.failureKind ?? "environment")
          : c.status;
      assert.equal(s.status, status);
      if (status === "passed" || status === "failed") {
        assert.equal(r.exitCode, status === "passed" ? 0 : 1);
        assert.equal(r.runnerExit, r.exitCode);
        assert.deepEqual(
          [r.ruyi.version, r.ruyi.source, r.ruyi.sha256, r.ruyi.expected],
          [cli, "pypi", wheel, "sha256:" + wheel],
        );
        assert.ok(
          r.ruyi.actual.split(/\s+/).includes(cli) && !r.ruyi.simulated,
        );
        assert.match(r.ruyi.actual, /Running on darwin\/aarch64\./);
        if (mode !== "cli") {
          assert.deepEqual(
            [r.version, r.sha256, r.installed, r.vscode, s.vscode],
            [
              beta,
              vsix,
              "ruyisdk.ruyisdk-vscode-extension@" + beta,
              host,
              host,
            ],
          );
          // verifyCalls also archives logs. Re-read its raw evidence here
          // without writing into the downloaded artifact.
          const calls = fs
            .readFileSync(join(base, "calls.jsonl"), "utf8")
            .trim()
            .split(/\r?\n/)
            .map((line) => JSON.parse(line));
          assert.ok(
            calls.some(
              (call) =>
                call.args[0] === "--porcelain" &&
                call.args[1] === "list" &&
                call.exit === 0 &&
                call.binary.endsWith("/ruyi-env/bin/ruyi") &&
                call.parent.includes("/Visual Studio Code.app/Contents/") &&
                /\/(Code Helper \(Plugin\)|Electron|Code Helper)$/.test(
                  call.parent,
                ),
            ),
            id + " 缺少 VS Code 调用真实 Ruyi 的记录",
          );
        }
        const proof = readJson(join(base, id + ".json.result")) as any;
        assert.equal(proof.status, status);
        for (const k of Object.keys(proof)) assert.deepEqual(c[k], proof[k]);
        if (mode === "ui") {
          assert.equal(c.screenshot, beta + "-" + id + ".png");
          const png = fs.readFileSync(join(base, c.screenshot));
          assert.ok(png.length > 1000);
          assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
        }
      }
      return {
        id,
        status: String(status),
        detail: String(c.error ?? r.error ?? s.error ?? mode),
      };
    });
    return { run, commit, cli, counts: count(cases), cases };
  });
}
