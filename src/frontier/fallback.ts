import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { join } from "node:path";
import { Workbench } from "vscode-extension-tester";
import {
  cfg,
  browser,
  openPackages,
  stable,
  restartProfile,
  notice,
} from "../pages";
import { need } from "../reach/judge";
import { output } from "./build";
import { evaluateShell, diagnostic, type Observation } from "./fallback-judge";

function check(file: string, args: string[]) {
  const result = spawnSync(file, args, { encoding: "utf8", timeout: 8000 });
  const error = (result.error as NodeJS.ErrnoException | undefined)?.code;
  return {
    exit: result.status,
    ...(error ? { error } : {}),
    text: result.stdout?.slice(0, 110),
  };
}
// Use a private, process-local PATH. The three runs have the same profile,
// VSIX, CLI, rules and absolute printf. No change to the system executables.
export async function fallbackUI(a: any) {
  const key = cfg.frontier?.key;
  const comparison =
    key === "S024-diagnostic" || key === "S024-base-diagnostic";
  const base = key === "S024-base-diagnostic";
  const root = process.env.TEST_RESOURCES,
    saved = process.env.PATH,
    old = process.env.VSCODE_CLI;
  need(
    saved &&
      root &&
      /^\/tmp\/p0-[a-zA-Z0-9]{6}$/.test(root) &&
      cfg.workspace === join(root, "workspace") &&
      fs.realpathSync(root) === root &&
      process.env.HOME === join(root, "home") &&
      process.platform === "linux" &&
      process.getuid?.() &&
      (key === "S024-shell" || comparison) &&
      cfg.ruyiVersion === "0.55.0" &&
      cfg.version === (base ? "0.1.8" : "0.1.9-beta.1") &&
      cfg.backend === "real",
    "需原版插件和隔离的 Linux 工作区",
  );
  const command = "/usr/bin/printf",
    artifact = join(cfg.workspace, "artifact.txt"),
    trace = join(root, "observed-shell");
  const rules = {
    version: "1",
    rules: [
      {
        id: "probe",
        name: "S024-shell",
        priority: 20,
        indicators: ["marker"],
        steps: [
          {
            name: "probe",
            command,
            args: ["%s", "S024", ">", "artifact.txt"],
            useShell: true,
          },
        ],
      },
    ],
  };
  fs.writeFileSync(join(cfg.workspace, "marker"), "", { flag: "wx" });
  fs.writeFileSync(
    join(cfg.workspace, ".ruyi-build-rules.json"),
    JSON.stringify(rules),
    { flag: "wx" },
  );
  a.scope = comparison
    ? "新建隔离工作区，使用同一真实命令与规则，在进程 PATH 同时缺少 bash 和 sh 时验证错误通知，再恢复原 PATH 复验成功及产物。"
    : "真实 VSIX 与 CLI，受控 PATH。首段 Bash 探测与启动均返回 42，第二段无法从 PATH 找到 bash 或 sh，第三段恢复宿主原 PATH。只写隔离项目。";
  a.rows = [];
  const rows: Observation[] = a.rows;
  try {
    for (const stage of ["nonzero", "none", "restored"] as const) {
      if (comparison && stage === "nonzero") continue;
      need(!fs.existsSync(artifact), "构建前必须没有结果");
      if (stage === "restored") {
        process.env.PATH = saved;
      } else {
        const local = join(root, "bin-" + stage);
        fs.mkdirSync(local, { mode: 0o700 });
        for (const file of [
          "python3",
          "env",
          "git",
          "locale",
          "uname",
          "which",
          "ls",
          "cat",
          "id",
          "readlink",
          "stat",
          "cut",
          "tr",
          "ps",
          "sed",
          "grep",
          "xprop",
          "xdg-mime",
          "dbus-send",
          "xdg-settings",
          "date",
          "realpath",
          "dirname",
        ]) {
          const system = "/usr/bin/" + file;
          if (fs.existsSync(system)) fs.symlinkSync(system, join(local, file));
        }
        if (stage === "nonzero") {
          fs.symlinkSync("/bin/sh", join(local, "sh"));
          fs.writeFileSync(
            join(local, "bash"),
            '#!/bin/sh\ncase "$1" in\n--version) echo check >> ' +
              trace +
              ";;\n-c) echo build >> " +
              trace +
              ";;\nesac\nexit 42\n",
            { flag: "wx", mode: 0o700 },
          );
        }
        process.env.PATH = local;
      }
      process.env.VSCODE_CLI = "1";
      await restartProfile();
      await openPackages();
      await stable((s) => s.rows.length > 0);
      const cmd = check(command, ["%s", "S024"]);
      const row: Observation & {
        evidence: string;
        notices?: string[];
        attempts?: string[];
      } = {
        stage,
        bash: check("bash", ["--version"]),
        sh: check("sh", ["-c", "exit 0"]),
        command,
        exist: cmd.exit === 0 && cmd.text === "S024",
        notice: "",
        log: "",
        file: null,
        done: false,
        evidence: "S024-" + stage + ".png",
      };
      rows.push(row);
      const start = fs.existsSync(trace)
        ? fs.readFileSync(trace, "utf8").length
        : 0;
      await new Workbench().executeCommand("RuyiSDK: Build Project");
      await notice(/^.*Build (?:succeeded|failed)/, row, undefined, 32000);
      row.notice = row.notices!.at(-1)!;
      const end = Date.now() + 6500;
      do {
        row.log = await output();
        row.done = await browser.driver.executeScript<boolean>(
          () =>
            !Array.from(
              document.querySelectorAll<HTMLElement>(
                ".notifications-toasts .notification-list-item-message",
              ),
            ).some(
              (e) =>
                e.checkVisibility() &&
                e.innerText.includes("Building with S024-shell"),
            ),
        );
        if (
          row.done &&
          /(?:=== Build succeeded ===|could not start:|failed \(exit code)/i.test(
            row.log,
          )
        )
          break;
        await browser.driver.sleep(140);
      } while (Date.now() < end);
      fs.writeFileSync(
        join(cfg.out, row.evidence),
        await browser.driver.takeScreenshot(),
        { encoding: "base64", flag: "wx" },
      );
      if (fs.existsSync(artifact)) {
        const info = fs.lstatSync(artifact);
        need(
          info.isFile() &&
            info.nlink === 1 &&
            info.size < 1024 &&
            fs.realpathSync(artifact) === artifact,
          "构建产物不属于隔离工作区",
        );
        row.file = fs.readFileSync(artifact, "utf8");
        fs.renameSync(artifact, join(root, "result-" + stage));
      }
      if (stage === "nonzero") {
        row.attempts = fs
          .readFileSync(trace, "utf8")
          .slice(start)
          .trim()
          .split("\n");
        need(
          row.attempts[0] === "check" && row.bash.exit === 42,
          "未证实插件实际经过指定故障注入",
        );
      }
      need(
        row.log.includes("S024-shell") && row.log.includes(command),
        "输出通道没有当前构建记录",
      );
    }
  } finally {
    process.env.PATH = saved;
    if (old === undefined) delete process.env.VSCODE_CLI;
    else process.env.VSCODE_CLI = old;
  }
  a.faults = comparison
    ? diagnostic(rows, base ? "bash" : "sh")
    : evaluateShell(rows);
  assert.deepEqual(a.faults, [], a.faults.join("；"));
}
