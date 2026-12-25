import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { join } from "node:path";
import { markerEvidence } from "./issueAudit";
import { fullProfile } from "./platformPlan";

type Source = {
  run: string;
  os: string;
  cli: string;
  id: string;
  ext: string;
  artifact: string;
};
type Extra = Source & { revision?: string; status: string };
export function supplements(sourceRun: string): Extra[] {
  const manifest = join("docs", "evidence", sourceRun + ".json");
  if (!fs.existsSync(manifest)) return [];
  const jobs: Source[] = JSON.parse(
    fs.readFileSync(manifest, "utf8").replace(/^\uFEFF/, ""),
  );
  return jobs.flatMap((j) => {
    if (!/^\d+$/.test(j.run) || !/^[a-z0-9.-]+$/.test(j.artifact))
      throw Error("无效补测引用");
    const folder = join("reports", "supplements", j.run);
    const ids =
      j.id === "full"
        ? fullProfile(j.os).entries.map((e) => e.split(":")[1])
        : [j.id];
    try {
      if (process.env.GITHUB_ACTIONS === "true")
        execFileSync(
          "gh",
          ["run", "download", j.run, "-n", j.artifact, "-D", folder],
          { timeout: 120000 },
        );
      const reports = fs
        .globSync("*/report.json", { cwd: folder })
        .map((f) => JSON.parse(fs.readFileSync(join(folder, f), "utf8")));
      const target = join(folder, "compatibility.json");
      const platformOk =
        j.artifact === "issue-check-294"
          ? j.os === "ubuntu-24.04"
          : JSON.parse(fs.readFileSync(target, "utf8")).target === j.os;
      return ids.map((id) => {
        const hits = reports.filter((r) => r.requested?.case === id);
        const r = hits[0],
          c = r?.cases?.[0];
        const valid =
          platformOk &&
          hits.length === 1 &&
          r.run === j.run &&
          r.backend === "real" &&
          r.cases.length === 1 &&
          c.id === id &&
          r.platform === (j.os.startsWith("macos") ? "darwin" : "linux") &&
          r.arch === (j.os.endsWith("arm64") ? "arm64" : "x64") &&
          (r.mode === "cli" || r.version === j.ext) &&
          r.requested.version === j.ext &&
          r.ruyi?.version === j.cli &&
          !!r.ruyi.sha256 &&
          r.ruyi.expected === "sha256:" + r.ruyi.sha256 &&
          !r.cleanupError;
        const proof =
          c?.status !== "passed" ||
          (!r.failureKind &&
            r.exitCode === 0 &&
            (id !== "VENV-05" || c.actual?.multi?.length === 2) &&
            (j.id === "full" ||
              !(
                id === "NEWS-06" ||
                (id === "NEWS-02" && j.os.startsWith("macos"))
              ) ||
              markerEvidence(
                c.actual,
                id === "NEWS-02" ? "Library/Caches" : "isolated-news-cache",
              )));
        return {
          ...j,
          id,
          revision: r?.revision,
          status: valid && proof ? String(c.status) : "unverified",
        };
      });
    } catch {
      console.warn("无法验证补测附件 " + j.run);
      return ids.map((id) => ({ ...j, id, status: "unverified" }));
    }
  });
}
