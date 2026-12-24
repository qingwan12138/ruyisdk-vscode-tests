import { execFileSync } from "node:child_process";
import semver from "semver";
// Upstream merge commits. Match the symptom independently before consulting ancestry.
export const fixes: Record<number, string> = {
  304: "e4ead036d214189c9dfc2987320b1b0157c4736f", // PR #306
  270: "d70a13a71717de68e0d236df04e8178f034a1d7b",
  271: "e8ef7a6a607ea32b88e24bb9d7c03c7acd8ffe60",
  272: "f6a0d171d8e02524bd99d13b9fbf9147e2cabe3e",
  273: "cbe832a46b6251d3ac5e4cab10af3588d4abb6f6",
};
export type Inclusion = "included" | "absent" | "unknown";
const cache = new Map<string, Inclusion>();
export function ancestry(base: string, ext: string): Inclusion {
  if (
    !/^[a-f0-9]{40}$/.test(base) ||
    !(/^[a-f0-9]{40}$/.test(ext) || semver.valid(ext))
  )
    return "unknown";
  const pair = base + "..." + ext;
  if (!cache.has(pair)) {
    let result: Inclusion = "unknown";
    try {
      const status = execFileSync(
        "gh",
        [
          "api",
          "repos/ruyisdk/ruyisdk-vscode-extension/compare/" +
            pair +
            "?per_page=1",
          "--jq",
          ".status",
        ],
        { encoding: "utf8", timeout: 30000 },
      ).trim();
      if (["identical", "ahead"].includes(status)) result = "included";
      if (["behind", "diverged"].includes(status)) result = "absent";
    } catch {
      console.warn("无法确认上游提交关系 " + pair);
    }
    cache.set(pair, result);
  }
  return cache.get(pair)!;
}
export const channel = (ext: string) =>
  /^[a-f0-9]{40}$/.test(ext)
    ? "开发版"
    : semver.prerelease(ext)
      ? "预发行版"
      : "正式版";
