import { catalog } from "./catalog";
import fs from "node:fs";

export const macVersions = ["0.55.0", "0.56.0-beta.20261217"];
export function fullProfile(distro: string) {
  const mac = distro.startsWith("macos");
  const native = distro.startsWith("ubuntu-");
  const excluded: { id: string; reason: string }[] = [];
  const entries: string[] = [];
  for (const c of catalog) {
    if (
      !["host", "ui", "offline", "recovery", "channels", "cli"].includes(
        c.kind,
      ) ||
      ("backend" in c && c.backend === "fixture")
    )
      continue;
    let reason = "";
    if (!mac && c.id === "PKG-MAC") reason = "macOS 专用工具链";
    if (!native && (c.kind === "offline" || c.id === "BUILD-307"))
      reason = "需要原生 Ubuntu runner 的 systemd 网络或路径隔离";
    if (mac) {
      if (
        [
          "PKG-04",
          "PKG-02",
          "PKG-RETRY",
          "CLI-PKG",
          "CLI-MIRROR",
          "SDK-05",
        ].includes(c.id)
      )
        reason = "依赖 Linux wlink 主机包或 Linux 安装流程";
      if (["CLI-CURL", "SDK-DOWNLOAD", "PKG-312", "PKG-313"].includes(c.id))
        reason = "下载目标选择器依赖 Linux 架构及可用二进制";
      if (
        [
          "CLI-VENV",
          "CLI-SYSROOT",
          "VENV-01",
          "VENV-03",
          "VENV-04",
          "VENV-06",
          "VENV-07",
          "VENV-SYSROOT",
          "VENV-309",
        ].includes(c.id)
      )
        reason = "固定 Linux 工具链或 ELF 校验依赖";
      if (c.kind === "channels") reason = "依赖 Linux 系统 Python 和多渠道安装";
    }
    if (reason) excluded.push({ id: c.id, reason });
    else entries.push(c.kind + ":" + c.id);
  }
  return {
    entries: ["host:HOST", ...entries.filter((e) => e !== "host:HOST")],
    excluded,
  };
}
if (require.main === module) {
  const p = fullProfile(process.env.DISTRO!);
  fs.writeFileSync(
    "reports/exclusions.json",
    JSON.stringify(p.excluded, null, 2),
  );
  console.log(p.entries.join("\n"));
}
