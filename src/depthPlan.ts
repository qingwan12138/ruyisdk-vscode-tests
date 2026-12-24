import assert from "node:assert/strict";
import { tag } from "./target";
import { output } from "./discover";

export function depthPlan(
  version: string,
  reference: string,
  cli: string,
  alternate: string,
) {
  assert(
    [version, reference, cli, alternate].every((v) => tag.test(v)),
    "depth 需要明确指定发行标签",
  );
  assert(version !== reference && cli !== alternate, "对照版本必须不同");
  const pairs = [version, reference].flatMap((ext) =>
    [cli, alternate].map((ruyi) => {
      const primary = ext === version && ruyi === cli;
      return {
        ext,
        ruyi,
        profile: primary ? "extended" : "smoke",
        distro: primary ? "all" : "ubuntu-24.04",
        prefix:
          "depth-" +
          (ext === version ? "target" : "reference") +
          "-" +
          (ruyi === cli ? "primary" : "alternate") +
          "-",
      };
    }),
  );
  const edge = [
    ["ui", "PKG-ABORT"],
    ["ui", "PKG-LITERAL"],
    ["offline", "PKG-03"],
    ["offline", "NEWS-06"],
    ["offline", "OFFLINE-UPDATE"],
    ["recovery", "PKG-RETRY"],
  ].map(([mode, id]) => ({ mode, id }));
  return { version, reference, cli, alternate, pairs, edge };
}
if (require.main === module) {
  const [version, reference, cli, alternate] = process.argv.slice(2);
  output("depth", depthPlan(version, reference, cli, alternate));
}
