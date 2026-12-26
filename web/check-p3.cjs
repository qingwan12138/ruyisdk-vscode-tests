const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process"),
  { pathToFileURL } = require("node:url");
function exercise() {
  const change = (id, value) => {
    const element = document.getElementById(id);
    element.value = value;
    element.dispatchEvent(new Event("input"));
  };
  const count = () => document.querySelectorAll("#results>details").length;
  function check(test) {
    if (!test) throw Error("P3 dashboard assertion failed");
  }
  const buttons = document.querySelectorAll("nav button");
  check(buttons.length === 5 && count() === data.scenarios.length);
  const source = data.scenarios.find((x) => x.id === "S034");
  if (source) {
    change("q", source.id);
    const node = document.querySelector('[data-key="S034"]');
    check(!!node);
    node.querySelector("summary").click();
    check(node.open && node.textContent.includes(source.expected));
    if (source.ids.length)
      check(node.querySelector("a[href*='/actions/runs/']"));
  }
  buttons[0].click();
  change("status", "gap");
  check(count() === data.scenarios.filter((s) => s.outcome === "gap").length);
  change("risk", "high");
  check(
    count() ===
      data.scenarios.filter((s) => s.outcome === "gap" && s.risk === "high")
        .length,
  );
  buttons[1].click();
  check(count() === data.tasks.length);
  buttons[2].click();
  check(count() === data.records.length);
  change("status", "failed");
  check(count() === data.records.filter((r) => r.status === "failed").length);
  buttons[3].click();
  check(count() === data.findings.length);
  buttons[4].click();
  check(count() === data.candidates.length);
  check(document.documentElement.scrollWidth <= innerWidth + 2);
  document.body.dataset.checked = "yes";
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ruyi-explore-"));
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
  for (const width of [1440, 480]) {
    const dom = execFileSync(
      process.env.CHROME || "google-chrome",
      [
        "--headless=new",
        "--no-first-run",
        "--disable-background-networking",
        "--disable-extensions",
        "--disable-gpu",
        "--user-data-dir=" + path.join(dir, "profile-" + width),
        "--window-size=" + width + ",900",
        "--dump-dom",
        pathToFileURL(file).href,
      ],
      {
        encoding: "utf8",
        timeout: 60000,
        maxBuffer: 32 * 1024 * 1024,
        windowsHide: true,
      },
    );
    assert.ok(
      dom.includes('data-checked="yes"'),
      "网页核验失败 " + dom.match(/<body[^>]+>/)?.[0].slice(0, 500),
    );
  }
  console.log(
    "P3 desktop and narrow layouts, evidence navigation and filters verified",
  );
} finally {
  fs.rmSync(dir, {
    recursive: true,
    force: true,
    maxRetries: 8,
    retryDelay: 300,
  });
}
