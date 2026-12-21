import { Blocked } from "./results";

type Row = {
  ty: string;
  name: string;
  category: string;
  vers: {
    semver: string;
    remarks: string[];
    is_installed: boolean;
    is_downloaded: boolean;
    download_size_host_bytes: number | null;
    pm?: { metadata?: { desc?: string }; binary?: { host: string }[] };
  }[];
};

// Prefer the historical QEMU comparison if the CLI confirms a usable
// binary. Otherwise choose a substantial transfer with bounded CI cost.
export function downloadTarget(rows: Row[], arch: string) {
  const host =
    arch === "arm64" ? "aarch64" : arch === "x64" ? "x86_64" : undefined;
  if (!host) throw new Blocked("未支持的下载测试架构 " + arch);
  const candidates = rows.flatMap((pkg) => {
    if (
      pkg.ty !== "pkglistoutput-v1" ||
      !["emulator", "toolchain"].includes(pkg.category) ||
      !pkg.vers.every((v) => v.is_installed === false)
    )
      return [];
    const v = pkg.vers.find((v) => v.remarks?.includes("latest"));
    const bytes = v?.download_size_host_bytes;
    if (
      !v?.semver ||
      v.is_downloaded !== false ||
      v.remarks.includes("no-binary-for-current-host") ||
      !v.pm?.binary?.some(
        (b) => b.host === host || b.host === "linux/" + host,
      ) ||
      !v.pm.metadata?.desc?.trim() ||
      !bytes ||
      !Number.isSafeInteger(bytes) ||
      bytes < 32 * 1024 * 1024
    )
      return [];
    return [
      {
        host,
        category: pkg.category,
        name: pkg.name,
        version: v.semver,
        bytes,
        description: v.pm.metadata.desc,
      },
    ];
  });
  const preferred = (c: (typeof candidates)[number]) =>
    Number(
      c.category === "emulator" && c.name === "qemu-system-riscv-upstream",
    );
  candidates.sort(
    (a, b) =>
      preferred(b) - preferred(a) ||
      a.bytes - b.bytes ||
      a.name.localeCompare(b.name),
  );
  if (!candidates.length)
    throw new Blocked(
      "真实索引中没有适用于 Linux " +
        host +
        " 的未安装、未缓存且有描述和下载大小的最新模拟器或工具链（至少 32 MiB）",
    );
  return candidates[0];
}
