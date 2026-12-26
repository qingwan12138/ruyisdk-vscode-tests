import { posix } from "node:path";
import { valid } from "semver";
import { need } from "../reach/judge";

export function bounded(root: string, file: string) {
  need(
    /^\/tmp\/p3-storage-[A-Za-z0-9]{6}(?:\/X002-[1-4])?$/.test(root) &&
      file.startsWith(root + "/") &&
      file === posix.normalize(file),
    "只允许本次临时目录内的规范绝对路径",
  );
  return file;
}
export function pinned(
  rows: any[],
  name: "wlink" | "qemu-user-riscv-upstream",
) {
  const category = name === "wlink" ? "board-util" : "emulator";
  const hit = rows.filter(
    (r) =>
      r.ty === "pkglistoutput-v1" && r.category === category && r.name === name,
  );
  need(
    hit.length === 1 && Array.isArray(hit[0].vers),
    "真实索引未找到唯一包 " + name,
  );
  const latest = hit[0].vers.filter((v: any) => v.remarks?.includes("latest"));
  need(latest.length === 1, "没有唯一最新版本");
  const v = latest[0],
    version = v.semver as string,
    bytes = v.download_size_host_bytes as number;
  const binary = v.pm?.binary?.filter(
    (b: any) => b.host === "x86_64" || b.host === "linux/x86_64",
  );
  need(
    valid(version) &&
      !v.remarks.includes("no-binary-for-current-host") &&
      binary?.length === 1 &&
      binary[0].distfiles?.length === 1,
    "没有有效独立的 Linux x86_64 版本",
  );
  const file = binary[0].distfiles[0] as string;
  const dist = v.pm?.distfiles?.filter(
    (d: any) => d.name === file && d.size === bytes,
  );
  need(
    /^[a-zA-Z0-9][a-zA-Z0-9+._-]*$/.test(file) &&
      dist?.length === 1 &&
      /^[a-f0-9]{64}$/.test(dist[0].checksums?.sha256) &&
      Number.isSafeInteger(bytes) &&
      bytes > 65536 &&
      bytes <= 64 * 1024 * 1024,
    "归档名、大小上限、主机或 SHA-256 不可核实",
  );
  return {
    name,
    category,
    version,
    bytes,
    file,
    sha: dist[0].checksums.sha256 as string,
    spec: category + "/" + name + "(==" + version + ")",
    tool: name === "wlink" ? "wlink" : "qemu-riscv64",
  };
}
export type Target = ReturnType<typeof pinned>;
export function recovered(
  t: Target,
  archive: { size: number; sha: string },
  installed: string[],
  executable: boolean,
) {
  return (
    archive.size === t.bytes &&
    archive.sha === t.sha &&
    installed.length === 1 &&
    installed[0] === t.version &&
    executable
  );
}

export function quotaTrace(trace: string, install: string) {
  const lines = trace.split("\n");
  const prlimit = lines.findIndex((l) =>
    /execve\("\/usr\/bin\/prlimit",.*=\s*0\s*$/.test(l),
  );
  const limited = lines.findIndex((l) =>
    /prlimit64\(0, RLIMIT_FSIZE, \{rlim_cur=(?:64\*1024|65536), rlim_max=(?:64\*1024|65536)\}, (?:NULL|\{rlim_cur=[^}]+\})\)\s*=\s*0\s*$/.test(
      l,
    ),
  );
  const tar = lines.findIndex((l) =>
    /execve\("\/usr\/bin\/tar",.*=\s*0\s*$/.test(l),
  );
  need(
    prlimit >= 0 && limited > prlimit && tar > limited,
    "缺少真实 tar 和内核 64 KiB 文件上限的执行记录",
  );
  for (const line of lines.slice(tar + 1)) {
    const hit =
      /\b(?:p?write(?:v|64)?|ftruncate)\(\d+<([^>]+)>.*=\s*-1 EFBIG\b/.exec(
        line,
      );
    if (
      hit &&
      hit[1].startsWith(install + "/.ruyi-tmp") &&
      hit[1] === posix.normalize(hit[1]) &&
      hit[1].endsWith("/bin/wlink")
    )
      return { path: hit[1], line, limit: 65536, errno: "EFBIG" };
  }
  need(false, "没有指定安装文件的 EFBIG 系统调用，不能据退出码推断空间故障");
}

// With detached:true the child is both group and session leader. Recheck the
// live /proc identity immediately before signalling only this task's group.
export function checkGroup(
  pid: number,
  parent: number,
  stat: string,
  actual: string,
  binary: string,
) {
  const fields = /^(\d+) \(.+\) ([RSD]) (\d+) (\d+) (\d+)\b/.exec(stat);
  need(
    Number.isSafeInteger(pid) &&
      pid > 1 &&
      pid !== parent &&
      fields &&
      Number(fields[1]) === pid &&
      Number(fields[3]) === parent &&
      Number(fields[4]) === pid &&
      Number(fields[5]) === pid &&
      actual === binary,
    "拒绝中断身份、父进程、进程组或会话不符的进程",
  );
}
export function cacheSample(
  row: any,
  request: string,
  t: Target,
  size: number,
) {
  return (
    row.ty === "downloadprogress-v1" &&
    request.length > 0 &&
    row.req_id === request &&
    row.done === false &&
    row.error === null &&
    (row.total_bytes === t.bytes || row.total_bytes === null) &&
    Number.isSafeInteger(row.progress_bytes) &&
    row.progress_bytes > 0 &&
    row.progress_bytes < t.bytes &&
    size > 0 &&
    size < t.bytes
  );
}
