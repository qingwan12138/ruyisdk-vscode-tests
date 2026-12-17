import * as vscode from "vscode";
import assert from "node:assert/strict";
import { realpathSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
const config = JSON.parse(process.env.P0!);
suite("Installed VSIX", () => {
  const key = config.selected[0].id;
  test(key, async () => {
    let status = "environment";
    try {
      const ext = vscode.extensions.getExtension(config.id);
      assert.ok(ext);
      status = "failed";
      await ext.activate();
      status = "environment";
      const commands = await vscode.commands.getCommands(true);
      const evidence = {
        id: ext.id,
        path: ext.extensionPath,
        version: ext.packageJSON.version,
        active: ext.isActive,
        vscode: vscode.version,
        language: vscode.env.language,
        commands: commands.filter((c) => c.startsWith("ruyi.packages.")),
        ruyi: vscode.workspace.getConfiguration("ruyi").get("ruyiPath"),
      };
      writeFileSync(
        join(config.out, "host.json"),
        JSON.stringify(evidence, null, 2),
      );
      assert.equal(ext.id.toLowerCase(), config.id);
      assert.equal(
        realpathSync(dirname(ext.extensionPath)),
        realpathSync(config.extensions),
      );
      assert.equal(evidence.version, config.version);
      assert.equal(evidence.vscode, config.vscode);
      assert.equal(evidence.language, config.locale);
      assert.equal(evidence.ruyi, config.ruyi);
      status = "failed";
      assert.ok(ext.isActive);
      for (const name of ["search", "clearSearch"])
        assert.ok(commands.includes("ruyi.packages." + name));
      if (config.version === "0.1.9-beta.1") {
        const menus = ext.packageJSON.contributes.menus;
        const checks = ["packages.copyPackageId","venv.clean","repo.set-priority","repo.disable","repo.enable","repo.remove"].map(name => {
          const command = "ruyi." + name;
          return {
            command,
            hidden: menus.commandPalette.some((item: any) => item.command === command && item.when === "false"),
            declared: ext.packageJSON.contributes.commands.some((item: any) => item.command === command),
            context: name.startsWith("repo.")
              ? menus["view/title"].some((item: any) => item.command === "ruyi.repo.manage")
              : menus["view/item/context"].some((item: any) => item.command === command),
          };
        });
        console.log("BETA-MENU", JSON.stringify(checks));
        writeFileSync(join(config.out, "menus.json"), JSON.stringify(checks));
        assert.ok(checks.every(c => c.hidden && c.declared && c.context));
      }
      await vscode.commands.executeCommand("ruyi.packages.clearSearch");
      if (config.backend === "real") {
        const { readFileSync } = await import("node:fs");
        const deadline = Date.now() + 30000;
        while (
          !readFileSync(config.calls, "utf8").includes('"list"') &&
          Date.now() < deadline
        )
          await new Promise((r) => setTimeout(r, 250));
      }
      writeFileSync(
        join(config.out, key + ".json.result"),
        JSON.stringify({ status: "passed", actual: evidence }),
      );
    } catch (error) {
      writeFileSync(
        join(config.out, key + ".json.result"),
        JSON.stringify({ status, error: String(error) }),
      );
      throw error;
    }
  });
});
