import semver from "semver";
import { need } from "./judge";
import { downloadTarget } from "../downloadTarget";

export type OriginalID = "I312" | "I313";
export const originalPackages = {
  I312: { category: "emulator", name: "qemu-system-riscv-upstream" },
  I313: { category: "toolchain", name: "gnu-milkv-milkv-duo-bin" },
} as const;

function versions(rows: any[], pkg: { category: string; name: string }) {
  const exact = rows.filter(
    (p) =>
      p?.ty === "pkglistoutput-v1" &&
      p.category === pkg.category &&
      p.name === pkg.name,
  );
  need(
    exact.length === 1 && Array.isArray(exact[0].vers),
    "真实索引中没有唯一的 " + pkg.category + "/" + pkg.name,
  );
  return exact[0].vers as any[];
}

export function originalTarget(id: OriginalID, rows: any[]) {
  const pkg = originalPackages[id];
  const latest = versions(rows, pkg).filter((v) =>
    v.remarks?.includes("latest"),
  );
  need(
    latest.length === 1 &&
      typeof latest[0].semver === "string" &&
      semver.valid(latest[0].semver),
    "原例目标缺少唯一可识别的最新版本",
  );
  // Apply the existing transfer constraints only to this issue's package.
  // Other matches of --name-contains must never substitute a different target.
  const { version, bytes } = downloadTarget(
    rows.filter(
      (p) =>
        p.category === pkg.category &&
        p.name === pkg.name &&
        p.ty === "pkglistoutput-v1",
    ),
    "x64",
  );
  need(
    id !== "I312" || /^11\.0\.0(?:-ruyi\.\d+)?(?:\+[\w.-]+)?$/.test(version),
    "原例指定的 QEMU 11.0.0 已非真实最新版本",
  );
  return { ...pkg, version, bytes };
}

export function originalState(
  rows: any[],
  target: ReturnType<typeof originalTarget>,
) {
  const all = versions(rows, target);
  const exact = all.filter((v) => v.semver === target.version);
  need(
    exact.length === 1 &&
      typeof exact[0].is_installed === "boolean" &&
      typeof exact[0].is_downloaded === "boolean" &&
      all.every((v) => v.semver === target.version || v.is_installed === false),
    "CLI 无法确认同一版本状态或存在其他已安装版本",
  );
  return {
    installed: exact[0].is_installed as boolean,
    downloaded: exact[0].is_downloaded as boolean,
  };
}

// The file is still open. Never interpret a partial JSON line, an earlier
// mirror's bytes, or the final successful transfer as an active download.
export function observedTransfer(stderr: string, bytes: number, at: number) {
  const records: any[] = [];
  let req = "";
  for (const line of stderr.split(/\r?\n/).slice(0, -1)) {
    if (!line.startsWith("{")) continue;
    const row = JSON.parse(line);
    if (row.ty === "downloadrequest-v1") {
      req = row.req_id;
      records.length = 0;
      continue;
    }
    if (row.ty !== "downloadprogress-v1") continue;
    need(
      typeof req === "string" && req.length > 0 && row.req_id === req,
      "进度与当前下载请求不符",
    );
    if (row.error !== null || row.done !== false) {
      records.length = 0;
      req = "";
      continue;
    }
    need(
      row.total_bytes === bytes &&
        Number.isSafeInteger(row.progress_bytes) &&
        row.progress_bytes >= 0 &&
        row.progress_bytes <= bytes &&
        Number.isSafeInteger(row.t) &&
        row.t > 0 &&
        Math.floor(row.t / 1000) <= Math.round(at * 1000),
      "传输字节、总量或时间戳与索引和采样时刻不符",
    );
    const last = records.at(-1);
    need(
      !last || (row.progress_bytes >= last.progress_bytes && row.t >= last.t),
      "同一请求内下载进度倒退",
    );
    if (row.progress_bytes > (last?.progress_bytes ?? 0)) {
      records.push(row);
      if (records.length > 2) records.shift();
    } else if (last) {
      // Keep the most recent observation of a plateau before the next advance.
      records[records.length - 1] = row;
    }
  }
  if (records.length !== 2 || records[1].progress_bytes >= bytes) return;
  return {
    at,
    req_id: req,
    bytes: records[1].progress_bytes as number,
    total: bytes,
    records,
  };
}
