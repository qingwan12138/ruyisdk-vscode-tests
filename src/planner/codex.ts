import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { isAbsolute, join, delimiter } from "node:path";
import { z } from "zod";
import type { PlannerProvider, Usage } from "./plan";

export function childEnvironment(env: NodeJS.ProcessEnv) {
  const allowed =
    /^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|USERPROFILE|APPDATA|LOCALAPPDATA|HOME|CODEX_HOME|LANG|LC_ALL|HOMEDRIVE|HOMEPATH|PROGRAMDATA|PROGRAMFILES|SYSTEMDRIVE)$/i;
  return Object.fromEntries(
    Object.entries(env).filter(([key]) => allowed.test(key)),
  );
}
export function cliOptions(
  schema: string,
  last: string,
  images: readonly string[] = [],
) {
  return [
    "exec",
    "--ephemeral",
    "--ignore-user-config",
    "--no-read-memories",
    "--no-subagents",
    "--sandbox",
    "read-only",
    "--skip-git-repo-check",
    "-c",
    'web_search="disabled"',
    ...[
      "multi_agent_v2",
      "apps",
      "plugins",
      "hooks",
      "shell_tool",
      "unified_exec",
    ].flatMap((k) => ["--disable", k]),
    ...images.flatMap((file) => ["--image", file]),
    "--json",
    "--output-schema",
    schema,
    "--output-last-message",
    last,
    "-",
  ];
}

const counts = z.object({
  input_tokens: z.number().int().nonnegative(),
  cached_input_tokens: z.number().int().nonnegative().default(0),
  output_tokens: z.number().int().nonnegative(),
});
export function parseEvents(log: string) {
  let usage: Usage | null = null,
    done = false;
  for (const line of log.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      throw Error("Codex 事件流格式错误");
    }
    if (e.type === "turn.failed" || e.type === "error")
      throw Error("Codex 生成失败");
    if (e.type === "turn.completed") {
      done = true;
      usage = counts.safeParse(e.usage).data ?? null;
    }
    if (
      e.type?.startsWith("item.") &&
      !["agent_message", "reasoning"].includes(e.item?.type)
    )
      throw Error("规划会话涉及非预期工具或事件，拒绝结果");
  }
  if (!done) throw Error("未收到 Codex 完成事件");
  return usage;
}

function executable() {
  const override = process.env.P3_CODEX_EXE;
  if (override) {
    if (!isAbsolute(override) || !fs.statSync(override).isFile())
      throw Error("P3_CODEX_EXE 必须指向本机的绝对可执行文件路径");
    return override;
  }
  const win = process.platform === "win32";
  for (const d of (process.env.PATH ?? "").split(delimiter)) {
    if (!isAbsolute(d)) continue;
    const p = join(d, win ? "codex.exe" : "codex");
    if (fs.statSync(p, { throwIfNoEntry: false })?.isFile()) return p;
  }
  if (win) {
    const pkg = spawnSync(
      join(
        process.env.SystemRoot!,
        "System32",
        "WindowsPowerShell",
        "v1.0",
        "powershell.exe",
      ),
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation",
      ],
      {
        windowsHide: true,
        timeout: 15000,
        encoding: "utf8",
        env: childEnvironment(process.env),
      },
    );
    if (pkg.status === 0 && isAbsolute(pkg.stdout.trim())) {
      const p = join(pkg.stdout.trim(), "app", "resources", "codex.exe");
      if (fs.existsSync(p)) return p;
    }
  }
  throw Error("未找到 Codex CLI，请安装或配置 P3_CODEX_EXE");
}
function diagnosis(stderr: string, log: string) {
  const s = stderr + " " + log;
  if (/429|rate.limit|usage.limit|quota/i.test(s))
    return "Codex 额度或速率限制";
  if (/401|403|unauthorized|refresh.token|not logged in/i.test(s))
    return "Codex 登录无效或权限不足";
  if (/invalid.*schema|invalid_json_schema/i.test(s))
    return "Codex 不接受此输出约束";
  if (/connection|network|timed out|reconnect|TLS|stream disconnected/i.test(s))
    return "Codex 网络或连接异常";
  if (/unexpected argument|unknown feature|unrecognized/i.test(s))
    return "Codex CLI 缺少所需隔离参数，请检查版本";
  return "Codex CLI 调用失败";
}

export const codex: PlannerProvider = localCodex();
export function localCodex(images: readonly Buffer[] = []): PlannerProvider {
  if (
    images.length > 6 ||
    images.some(
      (b) =>
        b.length > 1_000_000 ||
        b.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
        b.readUInt32BE(16) !== 680 ||
        b.readUInt32BE(20) !== 402,
    )
  )
    throw Error("只接受已复核的隔离截图");
  const copies = images.map((b) => Buffer.from(b));
  return {
    name: copies.length ? "codex-cli-visual" : "codex-cli",
    async generate({ prompt, schema }) {
      if (process.env.CI || process.env.GITHUB_ACTIONS)
        throw Error("禁止在 CI 使用个人登录");
      const bin = executable();
      const dir = fs.mkdtempSync(join(os.tmpdir(), "ruyi-p3-"));
      const options = {
        cwd: dir,
        encoding: "utf8",
        env: childEnvironment(process.env),
        windowsHide: true,
        shell: false,
        timeout: 15000,
      } as const;
      const schemaFile = join(dir, "schema.json"),
        last = join(dir, "answer.json");
      const files = copies.map((_, i) => join(dir, "input-" + i + ".png"));
      try {
        const version = spawnSync(bin, ["--version"], options);
        if (
          version.status !== 0 ||
          !/^codex-cli [\w.-]+$/.test(version.stdout.trim())
        )
          throw Error("Codex CLI 版本检查失败");
        const auth = spawnSync(bin, ["login", "status"], options);
        if (
          auth.status !== 0 ||
          !/Logged in using ChatGPT/i.test(auth.stdout + auth.stderr)
        )
          throw Error("仅接受本地 ChatGPT 登录，请先核查 codex login status");
        fs.writeFileSync(schemaFile, JSON.stringify(schema));
        for (const [i, image] of copies.entries())
          fs.writeFileSync(files[i], image, { flag: "wx", mode: 0o600 });
        const r = spawnSync(bin, cliOptions(schemaFile, last, files), {
          ...options,
          input: prompt,
          timeout: 900_000,
          maxBuffer: 4 * 1024 * 1024,
          killSignal: "SIGKILL",
        });
        const code = (r.error as NodeJS.ErrnoException | undefined)?.code;
        if (code === "ETIMEDOUT")
          throw Error("Codex 超过 15 分钟，停止本次规划");
        if (r.status !== 0)
          throw Error(
            diagnosis(r.stderr ?? "", r.stdout ?? "") +
              "，退出码 " +
              (r.status ?? code ?? "unknown"),
          );
        const usage = parseEvents(r.stdout);
        if (!fs.existsSync(last) || fs.statSync(last).size > 512 * 1024)
          throw Error("Codex 最终回答缺失或过大");
        let data: unknown;
        try {
          data = JSON.parse(fs.readFileSync(last, "utf8"));
        } catch {
          throw Error("Codex 最终回答不是 JSON");
        }
        return { data, usage, client: version.stdout.trim(), model: null };
      } finally {
        for (const f of [schemaFile, last, ...files])
          fs.rmSync(f, { force: true });
        fs.rmdirSync(dir);
      }
    },
  };
}
