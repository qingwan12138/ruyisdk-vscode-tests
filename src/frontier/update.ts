import assert from "node:assert/strict";
import { setup } from "../source/setup";
import { exerciseProgram } from "./author";

export function verifyDeferred(a: any) {
  const prompts = a.prompts.filter((p: string[]) => p.includes("Update now"));
  assert.deepEqual(prompts, [["Update now", "Later"]], "更新提示应只出现一次");
  assert.ok(
    a.initial.includes("0.56.0") &&
      a.initial.includes("0.55.0") &&
      !a.initial.includes("beta"),
  );
  assert.equal(a.available.length, 1);
  assert.ok(
    a.available[0].includes("0.56.0") && !a.available[0].includes("beta"),
  );
  assert.equal(a.preferred, "0.56.0");
  assert.equal(a.proceed, "pipx");
  assert.deepEqual(
    a.commands.filter((v: string) => v === "ruyi.setup.update"),
    ["ruyi.setup.update"],
  );
  assert.ok(
    a.execs.length === 1 &&
      a.execs[0].includes("pipx") &&
      a.execs[0].includes("ruyi"),
    "未触发受控更新",
  );
  assert.deepEqual(a.updates, [], "更新不得改写安装路径");
  assert.equal(a.before, a.after);
  assert.equal(a.active, 0);
  assert.equal(a.errors.length, 0);
}

export async function deferredUpdate(a: any) {
  const t = (k: string, ...args: string[]) =>
    k.replace(/\{(\d+)\}/g, (_, i) => String(args[i]));
  const h = setup(t, a);
  const file = h.config.ruyiPath!;
  h.versions.set(file, "Ruyi 0.55.0");
  a.before = file;
  a.feed = [
    { tag_name: "v0.58.0-beta.1", prerelease: true },
    { tag_name: "v0.56.0", prerelease: false },
    { tag_name: "v0.55.0", prerelease: false },
  ];
  h.state.fetch = async () => a.feed;
  a.events = [];
  // Pause the genuine upstream command at its two QuickPick boundaries.
  let next!: (choice: any) => void;
  let handling: Promise<unknown>;
  const waitAt = async (step: number) => {
    await new Promise((ok) => setImmediate(ok));
    if (h.picks.length < step)
      await Promise.race([handling, new Promise((ok) => setTimeout(ok, 70))]);
    assert.equal(h.picks.length, step, "未进入第 " + step + " 个选择器");
  };
  h.state.choose = (items) =>
    new Promise((ok) => {
      next = ok;
    });
  await exerciseProgram(
    "S053",
    a,
    {
      dismiss: async () => {
        h.state.chooseInfo = () => undefined;
        await h.notify("0.55.0");
        a.initial = h.info.at(0) ?? "";
        a.preferred = h.cached() ?? null;
        assert.equal(h.execs.length, 0);
      },
      silentCheck: async () => {
        await h.check("0.55.0");
        a.silentNotifications = h.info.length;
      },
      manage: async () => {
        handling = h.manage();
        await waitAt(1);
        a.available = h.suggest();
      },
      chooseUpdate: async () => {
        next(h.picks[0].find((p) => p.targetPath === "__update__"));
        await waitAt(2);
      },
      finish: async () => {
        const method = h.picks[1].find((p) => p.method === "pipx");
        a.proceed = method?.method;
        next(method);
        await handling;
        a.after = h.config.ruyiPath;
        a.active = h.state.activeProgress;
      },
      verify: async () => verifyDeferred(a),
    },
    async (step) => {
      a.events.push({
        step,
        notices: h.info.slice(),
        picks: h.picks.length,
        commands: h.commands.slice(),
        path: h.config.ruyiPath,
      });
    },
  );
}
