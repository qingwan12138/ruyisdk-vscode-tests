import fs from "node:fs";
import { join, basename } from "node:path";
import assert from "node:assert/strict";
import { sha } from "../planner/input";
import { hash, pinned } from "../target";
import { recipes, type Recipe } from "./protocol";
import { assertRecovery, assertCopy } from "./proof";
import {
  states,
  key,
  verifySlot,
  type Observation,
  type Slot,
  type Verified,
} from "./queue";

export type Identity = { run: string; revision: string; attempt: string };
export type Evidence = Observation &
  Identity & {
    directory: string;
    hashes: Record<string, string>;
    detail: string;
    summary: Record<string, unknown>;
    binary?: { extension: string; ruyi: string };
    folder?: string;
  };
export function signature(recipe: Recipe, error: string, a: any) {
  if (
    recipe === "cancel" &&
    /#312\b/.test(error) &&
    a.activeBytes?.[0] > 0 &&
    a.activeBytes[0] < a.activeBytes[1] &&
    /Command cancelled/.test(a.text) &&
    a.notices?.some((t: string) => t.includes("Failed to install package"))
  )
    return "#312";
  if (
    recipe === "board" &&
    /#311\b/.test(error) &&
    a.event?.trusted &&
    a.retained &&
    a.retained === a.selected &&
    a.inside?.length === 0 &&
    a.outside?.length === 0
  )
    return "#311";
  if (
    recipe === "progress" &&
    /无可见下载进度/.test(error) &&
    a.progress?.length === 0 &&
    a.installed?.length === 1 &&
    a.rawProgress?.some(([n, total]: number[]) => n > 0 && n < total)
  )
    return "#304";
  if (
    recipe === "busy" &&
    /#313\b/.test(error) &&
    a.stillRunning &&
    a.busy === false
  )
    return "#313";
  if (
    recipe === "shell" &&
    /#307\b/.test(error) &&
    a.activation?.exit > 0 &&
    a.bashProbes?.length === 3
  )
    return "#307";
  if (
    recipe === "tuple" &&
    /#309\b/.test(error) &&
    /tuple|conflict|covered/i.test(a.control)
  )
    return "#309";
  if (recipe === "local" && /#310\b/.test(error)) return "#310";
  if (
    recipe === "palette" &&
    /#308\b/.test(error) &&
    a.results?.["Show Home Page"]?.includes("RuyiSDK")
  )
    return "#308";
  return (
    "unclassified-" +
    sha(recipe + "|" + error.replace(/\s+/g, " ").slice(0, 220)).slice(0, 12)
  );
}
export function requirements(recipe: Recipe, a: any) {
  if (recipe === "recover") {
    assert.equal(a.recovery?.checked, true);
    assertRecovery(a.recovery);
  }
  if (["board", "home"].includes(recipe)) {
    assert.ok(a.event?.trusted);
    assertCopy(a.selected, a.retained, !!a.menu, a.pasted);
  }
  if (recipe === "readonly")
    assert.ok(
      a.dismissed && a.clipboardUnchanged && a.before && a.before === a.after,
    );
  if (recipe === "cards")
    assert.ok(
      a.context?.trusted &&
        a.context.prevented &&
        a.before === a.after &&
        a.filtered !== a.after,
    );
  if (recipe === "progress")
    assert.ok(a.progress.length && a.installed.length === 1);
}
export function verifyIdentity(r: any, s: Slot, id: Identity, b: Verified) {
  const j = s.job,
    c = r.cases[0];
  assert.equal(r.run, id.run);
  assert.equal(r.revision, id.revision);
  assert.deepEqual(r.exploration, j);
  assert.equal(r.mode, "ui");
  assert.equal(r.backend, "real");
  assert.equal(r.platform, "linux");
  assert.equal(r.arch, "x64");
  assert.equal(r.vscode, j.host);
  assert.equal(r.version, j.version);
  assert.equal(r.ruyi.version, j.cli);
  assert.equal(r.installed, "ruyisdk.ruyisdk-vscode-extension@" + j.version);
  assert.equal(r.cases.length, 1);
  assert.equal(c.id, recipes[j.recipe].id);
  assert.equal(r.requested.case, c.id);
  assert.equal(r.requested.version, j.version);
  assert.equal(r.requested.backend, "real");
  assert.equal(r.requested["ruyi-version"], j.cli);
  assert.match(r.sha256, /^[a-f0-9]{64}$/);
  assert.equal(
    "sha256:" + r.sha256,
    j.version === b.release.version
      ? b.release.vsix
      : "sha256:" + pinned.get(j.version),
  );
  assert.match(r.ruyi.sha256, /^[a-f0-9]{64}$/);
  assert.equal("sha256:" + r.ruyi.sha256, r.ruyi.expected);
  const exit = c.status === "passed" ? 0 : 1;
  assert.equal(r.exitCode, exit);
  assert.equal(r.runnerExit, exit);
  assert.ok(!r.cleanupError);
}
const json = (f: string) => JSON.parse(fs.readFileSync(f, "utf8"));
// actions/download-artifact@v7 flattens even pattern downloads when only
// one artifact matches. Select the layout using the signed-off slot, never
// guess from a report filename. observe() still validates every receipt.
export function artifactDirectory(root: string, s: Slot) {
  const expected = verifySlot(s);
  const nested = join(root, "p3-raw-" + expected.id);
  const flat = join(root, "slot.json");
  if (!fs.existsSync(flat)) return nested;
  assert.ok(
    fs.lstatSync(flat).isFile() &&
      !fs.readdirSync(root).some((f) => f.startsWith("p3-raw-")),
    "混合或不安全的证据目录",
  );
  const single = verifySlot(json(flat).slot);
  return single.id === expected.id ? root : nested;
}
export function observe(
  root: string,
  s: Slot,
  id: Identity,
  b: Verified,
): Evidence {
  const directory = "p3-raw-" + s.id;
  const out: Evidence = {
    slot: s,
    ...id,
    directory,
    status: "not-run",
    detail: "缺少启动或结果附件",
    hashes: {},
    signature: "",
    missing: ["report"],
    summary: {},
  };
  try {
    const path = artifactDirectory(root, s);
    if (!fs.existsSync(join(path, "slot.json"))) return out;
    const receipt = json(join(path, "slot.json"));
    assert.deepEqual(verifySlot(receipt.slot), verifySlot(s));
    for (const prop of ["run", "revision", "attempt"] as const)
      assert.equal(receipt[prop], id[prop]);
    const reports = fs
      .readdirSync(path)
      .filter(
        (f) =>
          /^p1-ui-[a-zA-Z0-9]+$/.test(f) &&
          fs.existsSync(join(path, f, "report.json")),
      );
    if (!reports.length) return out;
    assert.equal(reports.length, 1);
    const dir = join(path, reports[0]);
    out.folder = reports[0];
    for (const file of fs.readdirSync(dir, { withFileTypes: true })) {
      if (file.isFile()) out.hashes[file.name] = hash(join(dir, file.name));
    }
    const r = json(join(dir, "report.json")),
      c = r.cases[0],
      a = c.actual ?? {};
    assert.equal(r.run, id.run);
    assert.equal(r.revision, id.revision);
    assert.deepEqual(r.exploration, s.job);
    out.detail = String(c.error ?? r.error ?? "").slice(0, 420);
    out.status = states.parse(c.status);
    out.missing = [];
    if (
      out.status === "not-run" &&
      ["blocked", "script", "environment"].includes(r.failureKind)
    )
      out.status = r.failureKind;
    if (!["passed", "failed"].includes(out.status)) {
      out.retryable =
        out.status === "environment" &&
        !(
          r.hostAttempts?.length >= 2 &&
          r.hostAttempts.at(-1)?.state === "failed"
        ) &&
        /ECONNRESET|ETIMEDOUT|HTTP 50[234]|curl: \(28\)|connection reset/i.test(
          out.detail,
        );
      out.missing = ["business"];
      return out;
    }
    verifyIdentity(r, s, id, b);
    out.binary = { extension: r.sha256, ruyi: r.ruyi.sha256 };
    assert.ok(c.screenshot && basename(c.screenshot) === c.screenshot);
    for (const file of [
      "raw.log",
      "calls.jsonl",
      "report.json",
      c.screenshot,
    ]) {
      assert.ok(
        out.hashes[file] && fs.statSync(join(dir, file)).size > 0,
        "缺少原始证据 " + file,
      );
    }
    const png = fs.readFileSync(join(dir, c.screenshot));
    assert.ok(
      png.length > 1000 &&
        png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a",
      "截图不可读",
    );
    const trace = fs
      .readFileSync(join(dir, "calls.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.ok(
      trace.some(
        (row) =>
          row.args?.[0] === "--porcelain" &&
          row.args[1] === "list" &&
          row.exit === 0 &&
          row.parent.endsWith("/code") &&
          row.binary,
      ),
      "缺少插件真实 CLI 调用",
    );
    const recipe = s.job.recipe;
    if (recipe === "cancel" || recipe === "recover") {
      const calls = trace.filter(
        (row) =>
          row.event === "exec" &&
          row.args.includes("install") &&
          row.parent.endsWith("/code"),
      );
      if (recipe === "cancel")
        out.missing = ["quiescence", "retry", "uninstall"];
      if (out.status === "passed" || a.activeBytes)
        assert.ok(calls.length, "未记录安装调用");
      if (recipe === "recover" && out.status === "passed") {
        assert.deepEqual(
          calls.map((row) => row.pid),
          a.recovery.installs,
        );
        for (const file of [
          "active.png",
          "cancel.png",
          "post-cancel.png",
          "reinstalled.png",
          "cancel.stderr",
          "install.stderr",
        ])
          assert.ok(out.hashes[file], file);
      }
    }
    if (out.status === "failed")
      out.signature = signature(recipe, out.detail, a);
    else requirements(recipe, a);
    const rr = a.recovery;
    out.summary = {
      case: c.id,
      started: r.started,
      screenshot: c.screenshot,
      selected: a.selected,
      retained: a.retained,
      menu: a.menu,
      pasted: a.pasted,
      clipboardUnchanged: a.clipboardUnchanged,
      filter: a.filtered,
      target: a.downloadTarget?.name,
      version: a.downloadTarget?.version,
      transfer: a.activeBytes ?? rr?.bytes,
      progress: a.progress?.length,
      raw: a.rawProgress?.length,
      installed: a.installed,
      notification: rr?.notice,
      issue: rr?.notificationIssue,
      stopped: rr ? rr.stoppedAt - rr.signalAt : undefined,
      quiet: rr?.settled?.length,
      after: rr?.versionAfterCancel,
      retry: rr?.versions,
      uninstalled: rr?.afterUninstall,
      trace: trace.length,
    };
    return out;
  } catch (e) {
    out.status = "script";
    out.signature = "";
    out.detail = "证据核验失败 " + String(e).slice(0, 340);
    out.missing = ["integrity"];
    return out;
  }
}
export function summarize(records: Evidence[]) {
  assert.equal(new Set(records.map((r) => r.slot.id)).size, records.length);
  const counts = (subset: Evidence[]) =>
    Object.fromEntries(
      states.options.map((status) => [
        status,
        subset.filter((r) => r.status === status).length,
      ]),
    );
  return {
    first: counts(records.filter((r) => r.slot.reason === "first")),
    supplement: counts(records.filter((r) => r.slot.reason !== "first")),
    unique: new Set(
      records
        .filter((r) => ["passed", "failed"].includes(r.status))
        .map((r) => key(r.slot.job)),
    ).size,
  };
}
