import fs from "node:fs";

export const idleMs = 265_000;
export const maxTransferMs = 600_000;

// The CLI is only a liveness signal. UI assertions use ExTester notifications.
export class TransferWatch {
  bytes = 0;
  total?: number;
  lastAdvanceMs = 0;
  elapsedMs = 0;
  private size = 0;

  poll(file: string, elapsedMs: number) {
    this.elapsedMs = elapsedMs;
    const size = fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;
    if (size !== this.size) {
      this.size = size;
      const lines = fs.readFileSync(file, "utf8").split("\n");
      lines.pop(); // An in-flight JSON line is not evidence yet.
      for (const line of lines) {
        if (!line.startsWith("{")) continue;
        let row;
        try {
          row = JSON.parse(line);
        } catch {
          continue;
        }
        if (row?.ty !== "downloadprogress-v1") continue;
        const n = row.progress_bytes;
        if (!Number.isSafeInteger(n) || n <= this.bytes) continue;
        this.bytes = n;
        this.total = row.total_bytes;
        this.lastAdvanceMs = elapsedMs;
      }
    }
    if (
      elapsedMs >= maxTransferMs ||
      elapsedMs - this.lastAdvanceMs >= idleMs
    ) {
      const reason =
        elapsedMs >= maxTransferMs
          ? "下载总时限"
          : this.bytes > 0 && this.bytes === this.total
            ? "传输完成后未收到安装结果"
            : "下载字节未增长";
      const error = new Error(
        reason + " " + this.bytes + "/" + (this.total ?? "?") + " B",
      );
      error.name = "TimeoutError";
      throw error;
    }
  }
}
