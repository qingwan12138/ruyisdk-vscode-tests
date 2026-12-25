// Exercise the offline snapshot in the runner's browser, without modifying the published file.
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { execFileSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const assert = require("node:assert/strict");
function exercise() {
  const get = (id) => document.getElementById("xp-" + id);
  const check = (v) => {
    if (!v) throw Error("dashboard interaction failed");
  };

  const change = (key, value) => {
    const s = get(key);
    s.value = value;
    check(s.value === value);
    s.dispatchEvent(new Event("change"));
  };
  const b = snapshot[0][el("batch").selectedIndex];
  check(el("score").textContent.indexOf("报告读取失败") === -1);
  const platforms = (b.releases || []).flatMap((t) => t.platforms);
  const platformCount = platforms.reduce((n, p) => n + p.cases.length, 0);
  const total =
    b.rows.length +
    (b.scope?.missing || []).length +
    platformCount +
    (b.scope?.cross || []).reduce((n, p) => n + p.cases.length, 0);
  const visible = () =>
    get("data").querySelector("details").querySelectorAll("tbody tr").length;
  check(visible() === total);
  if (platformCount) {
    change("area", "跨平台");
    check(visible() === platformCount);
    const t = b.releases[0],
      p = t.platforms[0];
    change("ext", t.version);
    change("cli", t.cli);
    change("os", p.id);
    change("arch", p.id.endsWith("arm64") ? "ARM64" : "x86_64");
    check(visible() === p.cases.length);
    const m = (c) =>
      labels[snapshot[1].find((x) => x.id === c.id)?.module] || "其他";
    const c = p.cases[0];
    change("mod", m(c));
    change("outcome", states[c.status] || c.status);
    check(
      visible() ===
        p.cases.filter((x) => m(x) === m(c) && x.status === c.status).length,
    );
    get("reset").click();
    check(visible() === total);
  }
  if (b.supplemental?.length) {
    check(
      document.querySelectorAll("#supplements tbody tr").length ===
        b.supplemental.length,
    );
    check(b.supplemental.every((x) => x.status !== "passed" || x.revision));
  }
  if (b.tracking?.length) {
    const x = b.tracking.find((t) => t.target) || b.tracking[0];
    get("search").value = "#" + x.number;
    get("search").dispatchEvent(new Event("input"));
    check(get("issues").querySelector('a[href$="/issues/' + x.number + '"]'));
  }
  document.body.dataset.checked = "yes";
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-"));
try {
  const file = path.join(dir, "check.html");
  const html = fs.readFileSync(process.argv[2], "utf8");
  fs.writeFileSync(
    file,
    html.replace(
      "</html>",
      () =>
        "<script>Promise.resolve().then(" +
        exercise.toString() +
        ").catch(e=>document.body.dataset.problem=e.stack)</script></html>",
    ),
  );
  const dom = execFileSync(
    process.env.CHROME || "google-chrome",
    [
      "--headless=new",
      "--no-first-run",
      "--disable-extensions",
      "--disable-gpu",
      "--no-sandbox",
      "--user-data-dir=" + dir,
      "--dump-dom",
      pathToFileURL(file).href + "#" + process.argv[3],
    ],
    {
      encoding: "utf8",
      timeout: 90000,
      maxBuffer: 100 * 1024 * 1024,
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  if (!dom.includes('data-checked="yes"'))
    console.log(dom.match(/<body[^>]+>/)?.[0]?.slice(0, 500));
  assert.ok(
    dom.includes('data-checked="yes"'),
    "offline dashboard interaction failed",
  );
  console.log("Dashboard filters and row counts verified");
} finally {
  fs.rmSync(dir, {
    force: true,
    recursive: true,
    maxRetries: 4,
    retryDelay: 200,
  });
}
