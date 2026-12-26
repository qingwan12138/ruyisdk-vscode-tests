import { AssertionError } from "node:assert";
import { blobs } from "./reference";
export type Layer = "static" | "tool" | "host-fixture" | "node-fixture";
export type Trial = {
  id: string;
  variant: string;
  layer: Layer;
  status: "pass" | "fail" | "script" | "environment" | "insufficient";
  evidence: Record<string, any>;
  error?: string;
  ms: number;
};
export async function record(
  id: string,
  variant: string,
  layer: Layer,
  fn: (e: Trial["evidence"]) => unknown,
): Promise<Trial> {
  const start = Date.now();
  const evidence: Trial["evidence"] = {};
  try {
    await fn(evidence);
    if (!Object.keys(evidence).length) throw Error("缺少证据");
    return {
      id,
      variant,
      layer,
      status: "pass",
      evidence,
      ms: Date.now() - start,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status =
      error instanceof AssertionError
        ? "fail"
        : /ENOENT|P3_NODE22|ETIMEDOUT|ECONN|ENOSPC|EAI_AGAIN|unable to download/i.test(
              message,
            )
          ? "environment"
          : /缺少证据/.test(message)
            ? "insufficient"
            : "script";
    return {
      id,
      variant,
      layer,
      status,
      evidence,
      error: message.slice(0, 1200),
      ms: Date.now() - start,
    };
  }
}
export function tally(rows: Trial[]) {
  return Object.fromEntries(
    ["pass", "fail", "environment", "script", "insufficient"].map((s) => [
      s,
      rows.filter((t) => t.status === s).length,
    ]),
  );
}
export function results(rows: Trial[], runtime: string) {
  return { rows, counts: tally(rows), runtime, blobs: { ...blobs } };
}
