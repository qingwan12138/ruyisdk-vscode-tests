import assert from "node:assert/strict";

// Match Ruyi's non-interactive invocation. Source extraction has a separate view.
// Keep every other category, including new ones, so omissions still fail the oracle.
export function readPackageIndex(query: (...args: string[]) => unknown[]) {
  const raw = query("list", "--name-contains", "")
    .filter((item: any) => item?.ty === "pkglistoutput-v1")
    .map((item: any) => {
      assert.ok(
        typeof item.category === "string" &&
          item.category &&
          typeof item.name === "string" &&
          item.name,
        "无效的包元数据",
      );
      return { category: item.category as string, name: item.name as string };
    });
  return { raw, packages: raw.filter((row) => row.category !== "source") };
}
