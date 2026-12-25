import { fullProfile, macVersions } from "./platformPlan";
import fs from "node:fs";
import { join } from "node:path";
import { trend } from "./trend";
import type { Plan } from "./discover";

function read(path: string) {
  return fs.existsSync(path)
    ? JSON.parse(fs.readFileSync(path, "utf8"))
    : undefined;
}
type Target = NonNullable<Plan["releases"]>[number];
export function platform(
  t: Target,
  id: string,
  data: any,
  expanded = false,
  full = false,
) {
  const mac = id.startsWith("macos");
  const profile = full ? fullProfile(id) : undefined;
  const expected: string[] = profile
    ? profile.entries.map((e) => e.split(":")[1])
    : expanded
      ? read("compat/release.json")[mac ? "mac" : "linux"].map(
          (item: string) => item.split(":")[1],
        )
      : mac
        ? ["HOST", "PKG-271", "PKG-MAC"]
        : ["HOST", "PKG-271", "CLI-PKG", "PKG-04"];
  const items: any[] = data?.cases ?? [];
  const cases = expected.map((key) => {
    const found = items.filter((c) => c.id === key);
    const c = found[0];
    const valid =
      data?.prepared &&
      data.target === id &&
      items.length === expected.length &&
      found.length === 1 &&
      c.platform === (mac ? "darwin" : "linux") &&
      c.arch === (id.endsWith("arm64") ? "arm64" : "x64") &&
      c.ruyi === t.cli &&
      (key.startsWith("CLI-")
        ? c.mode === "cli"
        : c.extension === t.version &&
          c.mode ===
            (profile
              ? profile.entries
                  .find((e) => e.endsWith(":" + key))
                  ?.split(":")[0]
              : key === "HOST"
                ? "host"
                : "ui"));
    const status = !c
      ? "not-run"
      : valid
        ? c.status
        : c.status === "passed"
          ? "unverified"
          : c.status || "unknown";
    return {
      id: key,
      status: String(status),
      reason: undefined as string | undefined,
      verified: !!valid,
      cacheVerified: undefined as boolean | undefined,
      stability: undefined as ReturnType<typeof trend> | undefined,
    };
  });
  return {
    id,
    excluded: profile?.excluded,
    cases,
    complete: cases.every(
      (c) => c.verified && ["passed", "failed"].includes(c.status),
    ),
  };
}
export function monitor(root: string, p: Plan) {
  return (p.releases ?? []).map((t) => {
    const slot = p.expanded ? t.version + "_" + t.cli : t.version;
    const folder = join(root, "changes-" + slot);
    const files = fs.existsSync(folder)
      ? fs.globSync("**/changes.json", { cwd: folder })
      : [];
    const d = files.length === 1 ? read(join(folder, files[0])) : null;
    const diff =
      d?.baseline === t.baseline && d.version === t.version && d.cli === t.cli
        ? d.diff
        : null;
    const change = diff
      ? {
          complete: d.complete === true,
          files: diff.changes.length,
          commits: diff.added.length,
          prs: diff.pulls.length,
          published: d.published,
          warnings: d.warnings,
        }
      : null;
    const targets: { id: string }[] = read("compat/linux.json");
    const platforms = targets
      .filter(
        ({ id }) =>
          !id.startsWith("macos") ||
          t.cli === "0.55.0" ||
          (p.fullPlatforms && macVersions.includes(t.cli)),
      )
      .map(({ id }) => {
        const dir =
          "platform-" +
          slot +
          "-" +
          (id.startsWith("macos") ? "" : "linux-") +
          id;
        return platform(
          t,
          id,
          read(join(root, dir, "compatibility.json")),
          p.expanded,
          p.fullPlatforms,
        );
      });
    return {
      ...t,
      change,
      platforms,
      complete:
        !!change?.complete &&
        platforms.length > 0 &&
        platforms.every((x) => x.complete),
    };
  });
}
