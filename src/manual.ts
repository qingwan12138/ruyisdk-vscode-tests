export const manual: Record<string, string[]> = {
  "SDK-01": ["SDK-01"],
  "SDK-02": ["SDK-02"],
  "SDK-03": ["SDK-03"],
  "SDK-04": ["SDK-04"],
  "SDK-05": ["CLI-MIRROR", "SDK-05"],
  "SDK-06": ["SDK-06", "SDK-CHANNELS"],
  "SDK-07": ["SDK-07", "SDK-DOWNLOAD", "CLI-CURL"],
  "SDK-08": ["SDK-WELCOME", "SDK-08"],
  "SDK-09": ["OFFLINE-UPDATE", "SDK-09"],
  "SDK-10": ["SDK-10", "PKG-CLEAR"],
  "SDK-11": ["SDK-11"],
  "SDK-12": ["PKG-271"],
  "SDK-13": ["SDK-13"],
  "SDK-14": ["SDK-14"],
  "SDK-15": ["SDK-15"],
  "SDK-16": ["SDK-16", "SDK-BOUNDARY"],
  "PKG-01": ["PKG-272"],
  "PKG-02": ["PKG-02"],
  "PKG-03": ["PKG-03", "PKG-RETRY"],
  "PKG-04": ["PKG-04"],
  "PKG-05": ["PKG-04", "SDK-DOWNLOAD"],
  "BUILD-01": ["BUILD-DESC", "BUILD-01"],
  "BUILD-02": ["PKG-03", "BUILD-02"],
  "BUILD-03": ["VENV-04"],
  "BUILD-04": ["BUILD-04", "VENV-04"],
  "BUILD-05": ["BUILD-05"],
  "NEWS-01": ["NEWS-01"],
  "NEWS-02": ["NEWS-02"],
  "NEWS-03": ["NEWS-03"],
  "NEWS-04": ["NEWS-02"],
  "NEWS-05": ["NEWS-02"],
  "NEWS-06": ["NEWS-06"],
  "NEWS-07": ["NEWS-07"],
  "NEWS-08": ["NEWS-02"],
  "VENV-01": ["VENV-01"],
  "VENV-02": ["CLI-SYSROOT", "VENV-02"],
  "VENV-03": ["VENV-03"],
  "VENV-04": ["VENV-04"],
  "VENV-05": ["VENV-05"],
  "VENV-06": ["VENV-06"],
  "VENV-07": ["VENV-07"],
  "SDK-17": ["SDK-308"],
  "SDK-18": ["SDK-311"],
  "PKG-06": ["BETA-COUNT"],
  "PKG-07": ["PKG-310"],
  "PKG-08": ["PKG-312"],
  "PKG-09": ["PKG-313"],
  "BUILD-06": ["BUILD-307"],
  "NEWS-09": ["macos:NEWS-02"],
  "VENV-09": ["selection:VENV-05"],
  "VENV-10": ["VENV-309"],
  "VENV-08": ["VENV-SYSROOT", "CLI-SYSROOT", "VENV-03"],
};

// Each applicable backend must pass. SDK-13 needs separate Windows evidence.
export function summarize(
  results: Record<string, string>,
  windows: string[] = [],
) {
  const rows = Object.entries(manual).map(([id, checks]) => {
    const sources = checks.flatMap((check) => {
      const matches = Object.keys(results).filter((key) =>
        key.endsWith("/" + check),
      );
      return matches.length ? matches : [check];
    });
    const states = sources.map((k) => results[k] ?? "not-run");
    if (id === "SDK-13")
      states.push(...(windows.length === 3 ? windows : ["not-run"]));
    const result = states.includes("failed")
      ? "断言失败"
      : states.some((s) =>
            ["script", "environment", "blocked", "invalid"].includes(s),
          )
        ? "阻塞或异常"
        : states.some((s) => !["passed", "known-limit"].includes(s))
          ? "证据不全"
          : states.includes("known-limit")
            ? "已知限制"
            : "通过";
    return { id, sources, result };
  });
  const counts: Record<string, number> = {};
  for (const row of rows) counts[row.result] = (counts[row.result] ?? 0) + 1;
  return { counts, rows };
}
