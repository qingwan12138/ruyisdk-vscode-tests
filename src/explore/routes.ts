import { z } from "zod";
import { checkText, sha } from "../planner/input";
import { request, type PlannerProvider } from "../planner/plan";
import { runStage } from "../planner/run";
import { recipes, names, policy } from "./protocol";

type Scenario = { id: string; risk: string; backend: string };
const format = z.strictObject({
  routes: z
    .array(
      z.strictObject({
        id: z.string(),
        recipe: z.enum(["none", ...names]),
        limit: z.string().min(1).max(380),
      }),
    )
    .max(250),
});
export function routeRequest(scenarios: Scenario[]) {
  return request(
    "为独立规划阶段给出的所有场景逐一匹配探索动作。每个 id 必须且只能出现一次。所有动作仅在 Linux Ubuntu 24.04、真实 Ruyi 的 VS Code UI 上执行。不得把 real 动作分给 fixture 或 none。按实际断言和步骤匹配，不按相似名称推断。有直接证据贡献可部分匹配，limit 简写具体剩余缺口，完全适用也注明验证边界。缺动作、平台不符或只能间接佐证时选 none 并给具体原因。不得扩大动作能力或缩小原始验收条件。",
    { policy, capabilities: recipes, scenarios },
    format,
  );
}
export function parseRoutes(data: unknown, scenarios: Scenario[]) {
  checkText(JSON.stringify(data));
  const { routes } = format.parse(data);
  const map = new Map(routes.map((r) => [r.id, r]));
  if (
    !scenarios.length ||
    routes.length !== scenarios.length ||
    map.size !== routes.length ||
    new Set(scenarios.map((s) => s.id)).size !== routes.length
  )
    throw Error("场景遗漏或重复");
  return {
    routes: scenarios.map((s) => {
      const row = map.get(s.id);
      if (
        !row ||
        !row.limit.trim() ||
        (row.recipe !== "none" && s.backend !== "real")
      )
        throw Error("动作适用条件不匹配 " + s.id);
      return row;
    }),
  };
}
export type Route = ReturnType<typeof parseRoutes>["routes"][number];
export function routeRelease(
  root: string,
  scenarios: Scenario[],
  provider: PlannerProvider,
) {
  return runStage(root, "review", provider, routeRequest(scenarios), (raw) => ({
    policy,
    sourceHash: sha(JSON.stringify(scenarios)),
    ...parseRoutes(raw, scenarios),
  }));
}
