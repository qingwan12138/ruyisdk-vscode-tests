import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { browser, cfg, expand, pane, notice, stable } from "../pages";
import { query } from "../news";
import { TransferWatch } from "../transferWatch";
import { Blocked } from "../results";
import { assertRecovery, type Proc } from "./proof";
import type { downloadTarget } from "../downloadTarget";

type Exec = {
  pid: number;
  marker: string;
  args: string[];
  parent: string;
  binary: string;
  observer: number;
};
function installs(): Exec[] {
  return fs
    .readFileSync(cfg.calls, "utf8")
    .split("\n")
    .slice(0, -1)
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((t) => t.event === "exec" && t.args.includes("install"));
}
// Only read the marker we put on this isolated process tree. Never persist /proc/*/environ.
export function live(mark: Exec): Proc[] {
  const active: Proc[] = [];
  for (const id of fs.readdirSync("/proc").filter((id) => /^\d+$/.test(id))) {
    try {
      const file = join("/proc", id);
      const data = fs.readFileSync(join(file, "environ"));
      if (data.includes(Buffer.from("P3_TRANSFER_ID=" + mark.marker + "\0")))
        active.push({
          id,
          proc: fs.readFileSync(join(file, "comm"), "utf8").trim(),
        });
    } catch (e) {
      if (
        !["ENOENT", "ESRCH", "EACCES", "EPERM"].includes(
          (e as NodeJS.ErrnoException).code ?? "",
        )
      )
        throw e;
    }
  }
  return active;
}
function state() {
  const files: Record<string, number> = {};
  for (const key of ["XDG_CACHE_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME"]) {
    const root = join(process.env[key]!, "ruyi");
    if (!fs.existsSync(root)) continue;
    const walk = (path: string) => {
      for (const entry of fs.readdirSync(join(root, path), {
        withFileTypes: true,
      })) {
        const name = join(path, entry.name);
        if (name === "repos" || entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) walk(name);
        if (entry.isFile()) {
          const stat = fs.statSync(join(root, name), { throwIfNoEntry: false });
          if (stat) {
            files[key + "/" + name] = stat.size;
            files[key + "/" + name + "#mtime"] = stat.mtimeMs;
          }
        }
      }
    };
    walk("");
  }
  return { at: Date.now(), files };
}
const shot = async (name: string) =>
  fs.writeFileSync(
    join(cfg.out, name + ".png"),
    await browser.driver.takeScreenshot(),
    "base64",
  );
export async function recover(
  a: any,
  target: ReturnType<typeof downloadTarget>,
  details: (a: any, p: RegExp, t: string) => Promise<void>,
) {
  const d = browser.driver;
  const { category, name, version } = target;
  const r = (a.recovery = { target: name + "@" + version } as any);
  const versions = () =>
    query("list", "--name-contains", name)
      .find((x) => x.name === name && x.category === category)
      .vers.filter((v: any) => v.is_installed)
      .map((v: any) => v.semver);
  const watch = new TransferWatch();
  const stderr = join(cfg.out, "install.stderr");
  const start = performance.now();
  const samples: number[] = [];
  const sample = () => {
    watch.poll(stderr, performance.now() - start);
    if (watch.total && watch.bytes >= watch.total)
      throw new Blocked("传输已完成，未捕获主动取消窗口");
    if (watch.bytes && watch.bytes !== (samples.at(-1) ?? 0))
      samples.push(watch.bytes);
    return watch.total && samples.length >= 2;
  };
  await d.wait(sample, 180000, "下载字节未连续增长", 80);
  const [first] = installs();
  assert.ok(
    first &&
      first.binary === cfg.binary &&
      first.args.some((s) => s.includes(name) && s.includes(version)),
    "安装进程与选中版本不符",
  );
  r.first = first;
  r.origin = first.parent;
  r.before = live(first);
  r.writing = state();
  await shot("active");
  sample();
  r.bytes = samples.slice(-2);
  r.at = Date.now();
  r.total = watch.total;
  assert.equal(r.total, target.bytes);
  await notice(/Installing|Starting installation/i, a, "Cancel", 10000);
  r.signalAt = Date.now();
  await notice(
    /Failed to install package|Successfully installed|cancell?ed/i,
    a,
  );
  r.notice = a.notices.at(-1);
  await shot("cancel");
  if (/Failed to install/.test(r.notice)) {
    await details(a, /Failed to install package/, "Command cancelled");
    r.notificationIssue = 312;
    await shot("cancel-details");
  } else assert.match(r.notice, /cancell?ed/i);
  const deadline = Date.now() + 12000;
  do {
    r.after = live(first);
    if (!r.after.length) break;
    await d.sleep(200);
  } while (Date.now() < deadline);
  r.stoppedAt = Date.now();
  r.settled = [state()];
  for (let n = 0; n < 4; n++) {
    await d.sleep(520);
    r.settled.push(state());
  }
  r.after = live(first);
  assert.deepEqual(r.after, [], "取消后下载进程仍存活");
  assert.ok(
    r.before.some((p: Proc) => p.id === String(first.pid)),
    "取消前不能证明插件的进程正在传输",
  );
  fs.renameSync(stderr, join(cfg.out, "cancel.stderr"));
  r.versionAfterCancel = versions();
  r.notInstalled = r.versionAfterCancel.length === 0;
  assert.ok(r.notInstalled, "用户取消后包仍已安装");
  await stable((s) => s.rows.includes(category));
  await expand(category);
  await expand(name);
  const tree = await stable((s) => s.rows.includes(name));
  r.treeAfterCancel = tree;
  assert.ok(tree.rows.includes(version));
  r.labelAfterCancel = await (await pane.findItem(name))!.getText();
  assert.doesNotMatch(r.labelAfterCancel, /\b[1-9]\d*\/\d+ installed/);
  const action = await (
    await pane.findItem(version)
  )?.getActionButton("Install Package");
  r.canRetry = !!action && (await action.isEnabled());
  await shot("post-cancel");
  assert.ok(action && r.canRetry, "取消后同版本安装操作不可用");
  await action.click();
  await notice(/Install .*\?/, a, "Install");
  await notice(
    /Successfully installed|Failed to install package/,
    a,
    undefined,
    590000,
  );
  r.outcome = a.notices.at(-1);
  const calls = installs();
  r.installs = calls.map((x) => x.pid);
  r.second = calls[1];
  assert.ok(r.second && r.second.binary === cfg.binary);
  assert.deepEqual(r.second.args, first.args);
  assert.equal(r.second.parent, first.parent);
  r.retry = name + "@" + version;
  if (!/Successfully installed/.test(r.outcome)) {
    const err = fs.readFileSync(stderr, "utf8").slice(-2048);
    if (
      /Connection timed out|Could not resolve host|network is unreachable|HTTP.*(?:403|5\d\d)/i.test(
        err,
      )
    )
      throw new Blocked("重试时网络不可用，见 install.stderr");
    assert.fail("相同版本重试未成功 " + r.outcome);
  }
  assert.ok(r.outcome.includes(version));
  r.versions = versions();
  await stable((s) => s.rows.includes(name));
  r.label = await (await pane.findItem(name))!.getText();
  await shot("reinstalled");
  assert.deepEqual(r.versions, [version]);
  r.uninstall = execFileSync(
    cfg.binary,
    ["uninstall", "-y", category + "/" + name],
    { encoding: "utf8", timeout: 60000 },
  );
  r.afterUninstall = versions();
  assertRecovery(r);
  r.checked = true;
}
