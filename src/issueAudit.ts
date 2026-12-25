import fs from "node:fs";
import { join } from "node:path";
import type { issueTarget } from "./issueQueue";
export type Check = NonNullable<ReturnType<typeof issueTarget>> & {
  number: number;
  event: string;
};
export type Receipt = Check & {
  run: string;
  version: string;
  cli: string;
  status: string;
  result: string;
};
export function verdict(status: string, prior?: string) {
  if (status === "passed") return prior === "failed" ? "疑似修复" : "本次通过";
  if (status === "failed")
    return prior === "passed"
      ? "疑似回归"
      : prior === "failed"
        ? "连续失败，核查是否仍存在"
        : "断言失败，待核查";
  return "待复验";
}
// Only executable targets come from the local catalog. Proposals are inert review requests.
export function proposal(number: number, digest: string) {
  if (
    !Number.isSafeInteger(number) ||
    number < 1 ||
    !/^[a-f0-9]{64}$/.test(digest)
  )
    throw Error("无效候选");
  return {
    schema: 1,
    number,
    digest,
    provider: null,
    reviewRequired: true,
    executable: false,
    fields: ["preconditions", "steps", "expected", "evidence", "limitations"],
  };
}
export function markerEvidence(actual: any, base: string) {
  const probe = actual?.cacheProbe;
  return (
    probe?.path === base + "/ruyi/repos/ruyisdk/news" &&
    ["zh_CN", "en_US"].every((locale) => {
      const mark = probe?.markers?.[locale];
      return /^[a-f0-9]{32}$/.test(mark) && actual[locale]?.includes(mark);
    }) &&
    probe.markers.zh_CN !== probe.markers.en_US
  );
}
export function receipt(
  check: Check,
  reports: any[],
  history: Receipt[],
  run: string,
  version: string,
  cli: string,
): Receipt {
  const r = reports[0],
    c = r?.cases?.[0];
  const valid =
    reports.length === 1 &&
    r.run === run &&
    r.mode === check.mode &&
    r.backend === check.backend &&
    r.cases?.length === 1 &&
    c.id === check.id &&
    r.requested?.case === check.id &&
    r.requested?.version === version &&
    r.version &&
    (version === "latest" || r.version === version) &&
    !r.cleanupError &&
    !r.failureKind &&
    (check.backend === "fixture" ||
      (r.ruyi?.version === cli &&
        r.ruyi.sha256 === r.ruyi.expected?.replace(/^sha256:/, "") &&
        /^[a-f0-9]{64}$/.test(r.ruyi.sha256))) &&
    (c.status !== "passed" ||
      (r.exitCode === 0 &&
        (check.number !== 294 ||
          markerEvidence(c.actual, "isolated-news-cache")) &&
        (check.number !== 295 || c.actual?.multi?.length === 2)));
  const status = valid ? c.status : "unverified";
  const key = check.backend === "fixture" ? "fixture" : cli;
  const prev = history.find(
    (a) =>
      a.number === check.number &&
      a.id === check.id &&
      a.backend === check.backend &&
      a.cli === key &&
      a.run !== run &&
      ["passed", "failed"].includes(a.status),
  );
  return {
    ...check,
    run,
    version: r?.version ?? version,
    cli: key,
    status,
    result: verdict(status, prev?.status),
  };
}
if (require.main === module) {
  const dir = "reports/audit",
    file = join(dir, "history.json");
  fs.mkdirSync(dir, { recursive: true });
  const history: Receipt[] = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : [];
  const checks: Check[] = JSON.parse(process.env.CHECKS!);
  const rows = checks.map((check) =>
    receipt(
      check,
      fs
        .globSync("reports/checks/**/report.json")
        .map((p) => JSON.parse(fs.readFileSync(p, "utf8")))
        .filter((r) => r.requested?.case === check.id),
      history,
      process.env.GITHUB_RUN_ID!,
      process.env.VERSION!,
      process.env.CLI!,
    ),
  );
  console.log(rows);
  const seen = new Map<number, number>();
  fs.writeFileSync(
    file,
    JSON.stringify(
      [...rows, ...history].filter((x) => {
        const k = (seen.get(x.number) ?? 0) + 1;
        seen.set(x.number, k);
        return k <= 50;
      }),
      null,
      2,
    ),
  );
  const summary =
    rows
      .map(
        (x) =>
          "- #" + x.number + " " + x.id + " " + x.status + " · " + x.result,
      )
      .join("\n") + "\n";
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY!, summary);
  if (rows.some((x) => x.status !== "passed")) process.exitCode = 1;
}
