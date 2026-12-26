import { operationEdges, operationPlan } from "./operations";
import { cleanupChecks, cleanupPlan } from "./cleanup";
import { load } from "./fixtures";
import { searchChecks, searchPlan } from "./search";
import { setupChecks, setupPlan, type ExtraTest } from "./setup";
import { venvPlan, venvChecks } from "./venv";
import { record, results, Trial } from "./records";
export const gapsPlan: Record<string, number> = { ...setupPlan, ...venvPlan };
export const gapModules = 11;
export const edgeModules = 13;
export const edgePlan: Record<string, number> = {
  ...searchPlan,
  ...operationPlan,
  ...cleanupPlan,
};
export async function gapTests(
  t: (key: string, ...args: string[]) => string,
  host?: string,
  edge = false,
) {
  const rows: Trial[] = [];
  const run: ExtraTest = async (id, variant, fn) => {
    rows.push(
      await record(
        id,
        variant,
        host ? "host-fixture" : "node-fixture",
        async (e) => {
          let timer: NodeJS.Timeout | undefined;
          try {
            await Promise.race([
              fn(e),
              new Promise<never>((_, bad) => {
                timer = setTimeout(
                  () => bad(Error("受控输入没有按约定收敛，需检查测试轨迹")),
                  5000,
                );
              }),
            ]);
          } finally {
            if (timer) clearTimeout(timer);
          }
        },
      ),
    );
  };
  if (edge) {
    await searchChecks(run, t, !!host);
    await operationEdges(run, load, t, !!host);
    await cleanupChecks(run, t, !!host);
  } else {
    await setupChecks(run, t);
    await venvChecks(run, t);
  }
  return results(
    rows,
    (host ? "VS Code " + host : "Node.js " + process.version) +
      (edge ? " · 二轮补测" : host ? " · 增量测试宿主" : " · 增量模块"),
  );
}
