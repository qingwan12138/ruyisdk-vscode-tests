import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { load } from "./fixtures";
import type { ExtraTest } from "./setup";

export const cleanupPlan = { S080: 7, S082: 2 };

export function validateResolution(target: string, message: string) {
  assert.ok(
    message.includes("Cannot remove " + target + " as a virtual environment:"),
  );
  assert.match(
    message,
    /inside the workspace, must not contain a workspace folder, and bin\/ruyi-activate must be a file/,
  );
}
// Deliberately restrict the injected file system to a fresh tree. Even the
// success path cannot remove a directory. The real checks use realpath/stat.
export function serviceFor(
  vscode: unknown,
  helpers: unknown,
  ruyi: unknown,
  fsPort: object,
  errors: string[],
) {
  const env = load("venv/venv.service", {
    vscode,
    fs: fsPort,
    path,
    "../common/helpers": helpers,
    "../ruyi": ruyi,
    "../common/logger": {
      logger: {
        info: () => {},
        error: (...a: unknown[]) => errors.push(a.join(" ")),
      },
    },
    "./detection.helper": {},
    "./emulator.helper": {},
    "./profile.helper": {},
    "./sysroot.helper": {},
    "./venv.helper": {},
  });
  return env.VenvService.instance;
}
type Translate = (s: string, ...args: string[]) => string;
export async function cleanupChecks(
  run: ExtraTest,
  t: Translate,
  native: boolean,
) {
  const cases = [
    "outside",
    "workspace",
    "workspace/container",
    "workspace/container/nested",
    "workspace/missing",
    "workspace/folder",
    "workspace/valid",
  ] as const;
  const root = fs.realpathSync.native(
    fs.mkdtempSync(path.join(os.tmpdir(), "p3-guard-")),
  );
  const link = (s: string) => path.join(root, s);
  const mark = (s: string) => link(s + "/bin/ruyi-activate");
  const guard = (s: string) => link(s + "/p3-preserve");
  const inside = (s: string) => {
    if (!s.startsWith(root + path.sep) || path.resolve(s) !== s)
      throw Error("保护目录越界");
    return s;
  };
  try {
    for (const c of cases) {
      fs.mkdirSync(path.dirname(mark(c)), { recursive: true });
      fs.writeFileSync(guard(c), c, { flag: "wx" });
      if (c.endsWith("folder")) fs.mkdirSync(mark(c));
      else if (!c.endsWith("missing"))
        fs.writeFileSync(mark(c), "test marker", { flag: "wx" });
    }
    async function check(c: string, refreshFails?: boolean) {
      const deletion = refreshFails !== undefined;
      await run(
        deletion ? "S082" : "S080",
        deletion ? (refreshFails ? "删除失败后刷新也失败" : "仅删除失败") : c,
        async (e) => {
          const notifications: string[] = [],
            logs: string[] = [],
            prompts: string[] = [],
            deletes: string[] = [],
            refresh: string[] = [];
          const redact = (s: string) => s.replaceAll(root, "<scratch>");
          const target = link(c);
          let fail = refreshFails;
          const vscode = {
            l10n: { t },
            workspace: {
              workspaceFolders: ["workspace", "workspace/container/nested"].map(
                (s) => ({ uri: { scheme: "file", fsPath: link(s) } }),
              ),
            },
            EventEmitter: native
              ? require("vscode").EventEmitter
              : class {
                  event = () => {};
                  dispose() {}
                },
            commands: {
              executeCommand: async (name: string) => {
                refresh.push(name);
                if (fail) throw Error("P3_REFRESH_FAILED");
                return cases.filter((s) =>
                  fs.statSync(mark(s), { throwIfNoEntry: false })?.isFile(),
                );
              },
            },
            window: {
              showWarningMessage: async (
                _: string,
                opts: { modal: boolean; detail: string },
                yes: string,
              ) => {
                if (!opts.modal || yes !== "Delete" || opts.detail !== target)
                  throw Error("对话框与预期不符");
                prompts.push(redact(opts.detail));
                return deletion ? yes : undefined;
              },
              showErrorMessage: (s: string) => notifications.push(redact(s)),
              onDidCloseTerminal: () => ({ dispose() {} }),
            },
          };
          const port = {
            promises: {
              realpath: (s: string) => fs.promises.realpath(inside(s)),
              stat: (s: string) => fs.promises.stat(inside(s)),
              rm: async (s: string) => {
                deletes.push(redact(inside(s)));
                throw Error("EACCES P3_DELETE_DENIED");
              },
            },
          };
          const service = serviceFor(vscode, {}, {}, port, logs);
          const clean = load("venv/clean.command", {
            vscode,
            "../common/helpers": {},
            "./venv.helper": {},
          });
          try {
            let rejection = "";
            try {
              await clean.cleanVenvCommand(service, target);
            } catch (error) {
              rejection = redact(String(error));
            }
            const firstRefresh = refresh.slice();
            fail = false;
            const after =
              await vscode.commands.executeCommand("ruyi.venv.refresh");
            e.protected = cases.filter(
              (s) => fs.readFileSync(guard(s), "utf8") === s,
            );
            Object.assign(e, {
              target: redact(target),
              notifications,
              logs: logs.map(redact),
              prompts,
              deletes,
              rejection,
              firstRefresh,
              after,
            });
            assert.deepEqual(e.protected, cases);
            assert.ok(after.includes("workspace/valid"));
            if (deletion) {
              assert.deepEqual(prompts, [redact(target)]);
              assert.deepEqual(deletes, [redact(target)]);
              assert.deepEqual(firstRefresh, ["ruyi.venv.refresh"]);
              assert.ok(logs.some((s) => s.includes("P3_DELETE_DENIED")));
              assert.ok(
                notifications.some((s) => s.includes("P3_DELETE_DENIED")),
                "原始删除原因未传到用户通知，命令异常 " + rejection,
              );
              assert.equal(rejection, "");
              return;
            }
            assert.deepEqual(deletes, []);
            assert.equal(rejection, "");
            if (c === "workspace/valid") {
              assert.deepEqual(prompts, [redact(target)]);
              assert.deepEqual(notifications, []);
              assert.deepEqual(firstRefresh, []);
              return;
            }
            assert.deepEqual(prompts, []);
            assert.deepEqual(firstRefresh, ["ruyi.venv.refresh"]);
            assert.equal(notifications.length, 1);
            if (c.endsWith("/missing")) {
              assert.ok(notifications[0].includes(redact(mark(c))));
              assert.match(notifications[0], /ENOENT|no such file/i);
            } else validateResolution(redact(target), notifications[0]);
          } finally {
            service.dispose();
          }
        },
      );
    }
    for (const c of cases) await check(c);
    for (const failure of [false, true])
      await check("workspace/valid", failure);
  } finally {
    if (
      path.dirname(root) === fs.realpathSync.native(os.tmpdir()) &&
      path.basename(root).startsWith("p3-guard-")
    )
      fs.rmSync(root, { recursive: true, force: false });
  }
}
