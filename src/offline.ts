import assert from "node:assert/strict";
import { Blocked } from "./results";
type Version = {
  semver: string;
  remarks: string[];
  is_installed: boolean;
  download_size_host_bytes: number;
};
type Package = { name: string; category: string; vers: Version[] };
export function offlineTarget(rows: Package[]) {
  const pkg = rows.find(
    (p) => p.category === "emulator" && p.name === "qemu-system-riscv-upstream",
  );
  const latest = pkg?.vers.find((v) => v.remarks?.includes("latest"));
  if (!pkg || !latest?.semver || !(latest.download_size_host_bytes > 0))
    throw new Blocked("真实索引缺少可下载的 QEMU 最新版本");
  if (!pkg.vers.every((v) => v.is_installed === false))
    throw new Blocked("离线目标包必须尚未安装");
  return {
    name: pkg.name,
    category: pkg.category,
    version: latest.semver,
    bytes: latest.download_size_host_bytes,
  };
}
type Call = {
  binary: string;
  parent: string;
  outage: boolean;
  args: string[];
  exit: number;
};
export function verifyOfflineInstall(
  target: ReturnType<typeof offlineTarget>,
  calls: Call[],
  binary: string,
  versions: Version[],
) {
  assert.equal(calls.length, 1, "应由插件发起一次安装");
  const [call] = calls;
  assert.equal(call.binary, binary);
  assert.ok(call.parent.endsWith("/code"));
  assert.equal(call.outage, false, "不得用代理注入代替真实断网");
  assert.ok(
    call.args.includes("install") &&
      call.args.includes(
        target.category + "/" + target.name + "(==" + target.version + ")",
      ),
  );
  assert.ok(
    Number.isInteger(call.exit) && call.exit !== 0,
    "真实安装必须以非零状态退出",
  );
  assert.ok(
    versions.some((v) => v.semver === target.version) &&
      versions.every((v) => v.is_installed === false),
    "目标版本仍存在且没有任何版本安装成功",
  );
}

// VS Code's text model treats CR, LF and CRLF as line breaks. Preserve every
// logical line (including blank lines) and all non-EOL characters.
export function editorText(stderr: string) {
  return stderr.replace(/\r\n?/g, "\n");
}
