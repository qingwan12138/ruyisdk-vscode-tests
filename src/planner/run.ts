import fs from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { checkText, sha, type ReleaseInput } from "./input";
import {
  template,
  designRequest,
  parseDesign,
  type PlannerProvider,
  type Request,
} from "./plan";

export function save(file: string, value: unknown) {
  const tmp = file + "." + randomUUID() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
  fs.renameSync(tmp, file);
}
export async function runStage<T>(
  root: string,
  stage: "plan" | "review" | "author" | "repair" | "audit" | "vision",
  provider: PlannerProvider,
  request: Request,
  validate: (data: unknown) => T,
) {
  const promptHash = sha(request.prompt),
    schemaHash = sha(JSON.stringify(request.schema));
  const id = sha(
    JSON.stringify([stage, provider.name, template, promptHash, schemaHash]),
  );
  const dir = join(root, id),
    path = join(dir, stage + ".json"),
    response = join(dir, "response.json"),
    lock = join(dir, "busy");
  fs.mkdirSync(dir, { recursive: true });
  const metadata = {
    format: 1,
    stage,
    provider: provider.name,
    template,
    promptHash,
    schemaHash,
    inputBytes: Buffer.byteLength(request.prompt),
    executable: false,
    reviewRequired: true,
    testsExecuted: 0,
  };
  function assemble(
    record: Awaited<ReturnType<PlannerProvider["generate"]>> & {
      started: string;
      finished: string;
    },
  ) {
    return {
      ...metadata,
      client: record.client,
      model: record.model,
      usage: record.usage,
      started: record.started,
      finished: record.finished,
      ...validate(record.data),
    };
  }
  try {
    fs.writeFileSync(lock, String(process.pid), { flag: "wx" });
  } catch {
    throw Error("相同输入正在规划，请先核实 " + lock);
  }
  try {
    if (fs.existsSync(path)) {
      try {
        const plan = assemble(JSON.parse(fs.readFileSync(response, "utf8")));
        if (
          JSON.stringify(plan) !==
          JSON.stringify(JSON.parse(fs.readFileSync(path, "utf8")))
        )
          throw Error();
        return { plan, path, reused: true };
      } catch {
        throw Error("缓存校验失败，保留原文件，请核实 " + dir);
      }
    }
    const started = new Date().toISOString();
    const attempt = join(dir, "attempts", randomUUID());
    fs.mkdirSync(attempt, { recursive: true });
    try {
      const answer = await provider.generate(request);
      checkText(JSON.stringify(answer));
      const record = { ...answer, started, finished: new Date().toISOString() };
      save(join(attempt, "response.json"), record);
      const plan = assemble(record);
      save(response, record);
      save(path, plan);
      return { plan, path, reused: false };
    } catch (e) {
      save(join(attempt, "failed.json"), {
        ...metadata,
        started,
        finished: new Date().toISOString(),
        error: e instanceof Error ? e.message : "规划失败",
      });
      throw e;
    }
  } finally {
    fs.rmSync(lock, { force: true });
  }
}
export async function planRelease(
  input: ReleaseInput,
  provider: PlannerProvider,
  root = "reports/p3-plans",
) {
  const { changes, notes, ...release } = input.data;
  return runStage(root, "plan", provider, designRequest(input), (data) => ({
    source: input.id,
    release,
    omitted: input.omitted,
    files: changes.map(({ id, path }) => ({ id, path })),
    ...parseDesign(data, input),
  }));
}
