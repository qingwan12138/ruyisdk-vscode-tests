import { setupChecks, setupPlan, type ExtraTest } from "./setup";
import { venvPlan, venvChecks } from "./venv";
import { record, results, Trial } from "./records";
export const gapsPlan: Record<string, number> = { ...setupPlan, ...venvPlan };
export const gapModules = 11;
export async function gapTests(
  t: (key: string, ...args: string[]) => string,
  host?: string,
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
  await setupChecks(run, t);
  await venvChecks(run, t);
  return results(
    rows,
    host
      ? "VS Code " + host + " · 增量测试宿主"
      : "Node.js " + process.version + " · 增量模块",
  );
}
