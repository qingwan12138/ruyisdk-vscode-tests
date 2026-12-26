const fs = require("node:fs");
const { DISTRO, BASE } = process.env;
fs.mkdirSync("reports", { recursive: true });
const expected = fs.existsSync("reports/expected.txt")
  ? fs.readFileSync("reports/expected.txt", "utf8").trim().split("\n")
  : [];
const reports = fs
  .globSync("reports/*/report.json")
  .map((file) => JSON.parse(fs.readFileSync(file, "utf8")));
const cases = Array.from(
  { length: process.env.TRIALS === "3" ? 3 : 1 },
  (_, i) => i + 1,
).flatMap((trial) =>
  expected.map((key) => {
    const [mode, id] = key.split(":");
    const matches = reports.filter(
      (r) =>
        r.mode === mode &&
        (r.trial ?? 1) === trial &&
        r.backend === "real" &&
        r.cases.some((c) => c.id === id),
    );
    const report = matches.length === 1 ? matches[0] : undefined;
    const item = report?.cases.find((c) => c.id === id);
    return {
      id,
      trial,
      mode,
      status:
        item?.status === "passed" && report?.exitCode !== 0
          ? (report?.failureKind ?? "environment")
          : (item?.status ?? "not-run"),
      platform: report?.platform,
      arch: report?.arch,
      vscode: report?.vscode,
      error: item?.error ?? report?.error,
      extension: mode === "cli" ? null : report?.version,
      ruyi: report?.ruyi?.version,
    };
  }),
);
const result = {
  target: DISTRO,
  container: BASE || null,
  prepared: expected.length > 0,
  cases,
};
fs.writeFileSync("reports/compatibility.json", JSON.stringify(result, null, 2));
console.log("## " + DISTRO + " · " + (BASE || "原生 runner"));
if (!result.prepared) console.log("环境准备未完成，请查看构建和启动日志。");
console.log("\n|用例|类型|插件|Ruyi|结果|\n|---|---|---|---|---|");
for (const c of cases)
  console.log(
    [
      "",
      c.id + (process.env.TRIALS === "3" ? " ×" + c.trial : ""),
      c.mode,
      c.extension || "—",
      c.ruyi || "—",
      c.status,
      "",
    ].join("|"),
  );
if (!result.prepared || cases.some((c) => c.status !== "passed"))
  process.exitCode = 1;
