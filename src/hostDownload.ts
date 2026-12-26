import { setTimeout as pause } from "node:timers/promises";
import { downloadAndUnzipVSCode } from "@vscode/test-electron";

export type HostAttempt = {
  attempt: number;
  version: string;
  elapsedMs: number;
  codes: string[];
  state: "retry" | "failed" | "resolved";
};
const transient = new Set([
  "ETIMEDOUT",
  "ECONNRESET",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
]);

// Do not copy child error messages, request URLs, headers or credentials.
function failureCodes(error: unknown) {
  const seen = new Set<unknown>(),
    codes = new Set<string>();
  let complete = true;
  function visit(e: unknown, depth: number) {
    if (seen.has(e)) return;
    if (!e || typeof e !== "object" || depth > 6 || seen.size >= 16) {
      complete = false;
      return;
    }
    seen.add(e);
    const x = e as { code?: unknown; cause?: unknown; errors?: unknown[] };
    const children = Array.isArray(x.errors) ? x.errors : [];
    if (typeof x.code === "string" && transient.has(x.code)) codes.add(x.code);
    else if (x.code !== undefined || (!children.length && !x.cause))
      complete = false;
    if (children.length > 16) complete = false;
    for (const child of children.slice(0, 16)) visit(child, depth + 1);
    if (x.cause) visit(x.cause, depth + 1);
  }
  visit(error, 0);
  return { codes: [...codes], transient: complete && codes.size > 0 };
}
export function networkCodes(error: unknown) {
  return failureCodes(error).codes;
}

// Retry the pre-launch acquisition only. No rerun of any business step.
export async function resolveHost(
  version: string,
  record: (attempt: HostAttempt) => void,
  download: (version: string) => Promise<string> = (v) =>
    downloadAndUnzipVSCode(v),
  backoff: () => Promise<void> = () => pause(2500),
) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const started = performance.now();
    const describe = (state: HostAttempt["state"], codes: string[]) =>
      record({
        attempt,
        version,
        state,
        codes,
        elapsedMs: Math.round(performance.now() - started),
      });
    let binary: string;
    try {
      binary = await download(version);
    } catch (error) {
      const network = failureCodes(error);
      if (!network.transient) {
        describe("failed", network.codes);
        throw error;
      }
      if (attempt === 2) {
        describe("failed", network.codes);
        throw new Error(
          "VS Code " + version + " 下载准备失败 " + network.codes.join(", "),
          { cause: error },
        );
      }
      describe("retry", network.codes);
      await backoff();
      continue;
    }
    describe("resolved", []);
    return binary;
  }
  throw Error("VS Code 下载次数上限");
}
