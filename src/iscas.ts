import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import semver from "semver";
import { tag } from "./target";
const root = "https://mirror.iscas.ac.cn/ruyisdk/ruyi/";
export function mirrorURL(version: string, arch: string) {
  assert.ok(
    tag.test(version) &&
      semver.valid(version) &&
      ["arm64", "amd64"].includes(arch),
  );
  return root + "tags/" + version + "/ruyi-" + version + "." + arch;
}
export function directory(html: string) {
  const versions = Array.from(
    html.matchAll(/href="([^"/]+)\/"/g),
    (m) => m[1],
  ).filter((v) => tag.test(v) && semver.valid(v));
  assert(versions.length, "镜像未返回发行目录");
  return [...new Set(versions)].sort(semver.rcompare);
}
export function inspectMirror(stable: string, preview?: string) {
  const observed = new Date().toISOString();
  return (
    [
      ["stable", stable],
      ["testing", preview],
    ] as const
  ).map(([channel, version]) => {
    const url = root + channel + "/";
    try {
      const list = directory(
        execFileSync(
          "curl",
          ["-fsSL", "--max-time", "12", "--proto", "=https", url],
          {
            encoding: "utf8",
            timeout: 15000,
            stdio: ["ignore", "pipe", "pipe"],
          },
        ),
      );
      return {
        observed,
        url,
        channel,
        version,
        latest: list[0],
        status: !version
          ? "无对应目标"
          : list.includes(version)
            ? "目录已列出"
            : "目录未列出，可能尚未同步",
      };
    } catch {
      return {
        observed,
        url,
        channel,
        version,
        status: "镜像目录不可用，未确认同步状态",
      };
    }
  });
}
