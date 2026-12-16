const { defineConfig } = require("@vscode/test-cli");
const { locale,code, workspace, profile, extensions } = JSON.parse(process.env.P0);
module.exports = defineConfig({
  useInstallation: { fromPath: code },
  extensionDevelopmentPath: __dirname,
  files: "dist/host.test.js",
  workspaceFolder: workspace,
  launchArgs: [
    "--user-data-dir=" + profile,
    "--extensions-dir=" + extensions,
    "--locale="+locale,
    "--disable-workspace-trust",
    "--skip-welcome",
    "--skip-release-notes",
    "--disable-gpu",
  ],
  mocha: { ui: "tdd", timeout: 60000 },
});
