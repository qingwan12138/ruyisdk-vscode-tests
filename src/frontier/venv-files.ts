import fs from "node:fs";
import { dirname, join, relative } from "node:path";
import { createHash } from "node:crypto";
import { need } from "../reach/judge";
import { Blocked } from "../results";

export function localDirectory(dir: string) {
  const stat = fs.lstatSync(dir);
  need(
    stat.isDirectory() &&
      fs.realpathSync(dir) === dir &&
      stat.uid === process.getuid?.(),
    "目录不是当前测试账号的独立真实路径",
  );
  return dir;
}

// The environments may contain symlinks to the shared compiler. Never follow
// those links while recording the other environment or changing permissions.
export function envManifest(dir: string) {
  const entries: string[] = [];
  function walk(parent: string) {
    for (const f of fs.readdirSync(parent, { withFileTypes: true })) {
      const file = join(parent, f.name),
        name = relative(dir, file);
      if (f.isDirectory()) {
        entries.push(name + "/");
        walk(file);
      } else if (f.isSymbolicLink())
        entries.push(name + " -> " + fs.readlinkSync(file));
      else {
        need(f.isFile(), "环境中包含不可识别文件");
        entries.push(
          name +
            " " +
            createHash("sha256").update(fs.readFileSync(file)).digest("hex"),
        );
      }
    }
  }
  walk(localDirectory(dir));
  need(
    entries.some((s) => s.startsWith("bin/ruyi-activate ")),
    "缺少虚拟环境激活文件",
  );
  return createHash("sha256").update(entries.sort().join("\n")).digest("hex");
}

export function cleanupTarget(workspace: string) {
  // Both mutation sites are limited to one freshly seeded, top-level target.
  need(
    /^\/tmp\/p0-[a-zA-Z0-9]{6}\/workspace$/.test(workspace),
    "工作区必须位于本次 runner 临时目录内",
  );
  const dir = localDirectory(join(localDirectory(workspace), "target"));
  need(
    fs.statSync(join(dir, "bin", "ruyi-activate")).isFile(),
    "不处理未确认的虚拟环境",
  );
  return dir;
}

// Preserve the removed directory for a second digest check; move it outside
// *all* workspace roots. A stale UI node should behave as after external rm.
export function quarantine(workspace: string) {
  const dir = cleanupTarget(workspace);
  const container = fs.mkdtempSync(join(dirname(workspace), "stale-"));
  const backup = join(localDirectory(container), "target");
  fs.renameSync(dir, backup);
  return backup;
}

// Restore the exact original mode on each opened directory even if WebDriver
// fails. O_NOFOLLOW prevents chmod on a symlink; no compiler files are touched.
export async function readOnlyTarget<T>(
  workspace: string,
  events: any[],
  test: () => Promise<T>,
) {
  const target = cleanupTarget(workspace);
  const opened: { fd: number; mode: number; event: any }[] = [];
  function restrict(dir: string) {
    localDirectory(dir);
    for (const f of fs.readdirSync(dir, { withFileTypes: true }))
      if (f.isDirectory()) restrict(join(dir, f.name));
    const fd = fs.openSync(
      dir,
      fs.constants.O_RDONLY |
        fs.constants.O_NOFOLLOW |
        fs.constants.O_DIRECTORY,
    );
    const mode = fs.fstatSync(fd).mode & 0o777;
    const event = {
      path: relative(workspace, dir),
      mode,
      restricted: mode & ~0o222,
    };
    opened.push({ fd, mode, event });
    events.push(event);
    fs.fchmodSync(fd, event.restricted);
    try {
      fs.accessSync(dir, fs.constants.W_OK);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EACCES") return;
      throw e;
    }
    throw new Blocked("目标仍可写，无法模拟普通用户删除受限");
  }
  try {
    restrict(target);
    return await test();
  } finally {
    for (const { fd, mode, event } of opened.reverse()) {
      try {
        fs.fchmodSync(fd, mode);
        event.restored = fs.fstatSync(fd).mode & 0o777;
      } finally {
        fs.closeSync(fd);
      }
    }
  }
}
