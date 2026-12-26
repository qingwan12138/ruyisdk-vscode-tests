import assert from "node:assert/strict";
import { test } from "node:test";
import { Blocked } from "../results";
import { originalFaults, verifyOriginalObservations } from "./original-judge";
import { originalPackages, type OriginalID } from "./original-observations";

test("I313 can show a disabled button or a spinner, but not an unrelated row or notice", () => {
  const { a } = fixture("I313");
  const disabled = {
    enabled: false,
    busy: false,
    html: a.during.html.replace("<a ", '<a aria-disabled="true" '),
  };
  assert.deepEqual(
    originalFaults("I313", { ...a, busy: true, during: disabled }),
    [],
  );
  for (const change of [
    { duringNotices: ["Installing " + a.package.name + "-other..."] },
    {
      afterRefresh: {
        ...a.afterRefresh,
        label: a.package.name + "-other(1/2 installed)",
      },
    },
    {
      during: { ...a.during, html: a.during.html.replace(a.version, "other") },
    },
    { during: { ...a.during, enabled: false }, busy: true },
    { activeTransfer: { ...a.activeTransfer, bytes: a.indexBytes } },
    { transfer: { ...a.transfer, records: a.transfer.records.slice(1) } },
  ])
    assert.throws(() => originalFaults("I313", { ...a, ...change }), Blocked);
});

test("I312 requires a genuine target failure with the visible cancellation reason", () => {
  const { a } = fixture("I312");
  for (const change of [
    { detailsTarget: [{ ready: false, rect: [2, 2, 20, 20] }] },
    { cancelTarget: [{ ready: true, rect: [1, 2, 0, 10] }] },
    {
      cancelNotice: 'Failed to install package "other".',
      notices: [...a.notices.slice(0, 2), 'Failed to install package "other".'],
    },
    { text: "Command cancelled", details: "Network failure" },
    { cancelClickAt: 41 },
  ])
    assert.throws(() => originalFaults("I312", { ...a, ...change }), Blocked);
});

test("offline evidence needs one official install with an unbroken matching request", () => {
  for (const id of ["I312", "I313"] as const) {
    for (const file of [
      "calls.jsonl",
      "before.jsonl",
      "afterInstall.jsonl",
      "afterRefreshCli.jsonl",
      "install.stderr",
    ]) {
      const { files, check } = fixture(id);
      files[file] = "";
      assert.throws(check);
    }
    for (const mutate of [
      (f: Record<string, string>) =>
        (f["calls.jsonl"] += f["calls.jsonl"].split("\n")[1] + "\n"),
      (f: Record<string, string>) =>
        (f["calls.jsonl"] = f["calls.jsonl"].replaceAll("/code", "/other")),
      (f: Record<string, string>) =>
        (f["install.stderr"] +=
          JSON.stringify({ ty: "downloadrequest-v1", req_id: "other" }) + "\n"),
      (f: Record<string, string>) =>
        (f["install.stderr"] +=
          JSON.stringify({ ty: "downloadprogress-v1", req_id: "other" }) +
          "\n"),
    ]) {
      const { files, check } = fixture(id);
      mutate(files);
      assert.throws(check);
    }
  }
});

test("terminal progress and the selected version row are separate from the original issue signature", () => {
  for (const id of ["I312", "I313"] as const) {
    const { a } = fixture(id);
    const stale = originalFaults(id, {
      ...a,
      terminal: [a.notices[1]],
      stopped: false,
    });
    assert.equal(stale.length, 2);
    if (id === "I313") {
      const hidden = originalFaults(id, {
        ...a,
        afterRefresh: { ...a.afterRefresh, meta: a.original },
      });
      assert.ok(hidden.includes("目标版本行未确认安装成功"));
    } else
      assert.throws(
        () => originalFaults(id, { ...a, cancelClicked: false }),
        Blocked,
      );
  }
});

function fixture(id: OriginalID) {
  const cancel = id === "I312",
    pkg = originalPackages[id],
    { name, category } = pkg;
  const version = cancel
    ? "11.0.0-ruyi.20260421"
    : "0.20240731.0+git.67688c7335e7";
  const total = 95720659,
    req_id = "0123456789abcdef0123456789abcdef";
  const row = (state: "ready" | "busy" | "installed") => ({
    enabled: state === "ready",
    busy: state === "busy",
    html:
      '<div role="treeitem" aria-label="' +
      category +
      "/" +
      name +
      "@" +
      version +
      '\nDescription">' +
      (state === "ready"
        ? '<a role="button" aria-label="Install Package"></a>'
        : state === "busy"
          ? '<span class="codicon-loading"></span>'
          : '<span class="codicon-check"></span>') +
      "</div>",
  });
  const ui = { rows: [category, name, version] },
    target = [
      { ready: true, rect: [2, 2, 20, 20] },
      { ready: true, rect: [2, 2, 20, 20] },
    ];
  const progress = (seconds: number, n: number, done = false) => ({
    ty: "downloadprogress-v1",
    t: seconds * 1e6,
    req_id,
    progress_bytes: n,
    total_bytes: total,
    error: null,
    done,
  });
  const records = [progress(33, 1024), progress(34, 2048)];
  const transfer = { at: 35, req_id, bytes: 2048, total, records };
  const notices = [
    "Install " + name + " " + version + "?",
    "Installing " + name + "...: Starting installation...",
    cancel
      ? 'Failed to install package "' + name + '".'
      : "✓ Successfully installed " + name + " " + version,
  ];
  const ops = [
    "selectPackage",
    "install",
    "observeTransfer",
    ...(cancel
      ? ["cancel", "readNotice", "readDetails"]
      : ["inspectRow", "waitForFinish"]),
    "checkState",
    "verify",
  ];
  const a: any = {
    package: pkg,
    version,
    indexBytes: total,
    actions: ops.map((op, i) => ({ op, at: (i + 1) * 10 })),
    errors: [],
    rowBefore: ui,
    original: row("ready"),
    before: { installed: false, downloaded: false },
    transfer,
    activeTransfer: { ...transfer, at: 42 },
    activeBytes: [2048, total],
    notices,
    noticeAt: 55,
    afterInstall: { installed: !cancel, downloaded: !cancel },
    afterRefreshCli: { installed: !cancel, downloaded: !cancel },
    afterRefresh: {
      tree: ui,
      meta: row(cancel ? "ready" : "installed"),
      label: name + (cancel ? "(2 versions)" : "(1/2 installed)"),
      installed: !cancel,
    },
    terminal: [notices[2]],
    stopped: true,
    finalBusy: false,
    ...(cancel
      ? {
          cancelClickAt: 43,
          cancelAt: 44,
          cancelClicked: true,
          cancelTarget: target,
          cancelNotice: notices[2],
          detailsTarget: target,
          detailsClicked: true,
          detailsAt: 63,
          details: "Command cancelled",
          text: "Command cancelled",
        }
      : {
          during: row("ready"),
          busy: false,
          rowAt: 41,
          duringNotices: [notices[1]],
          stillRunning: true,
          finishNotice: notices[2],
        }),
  };
  const root = "/tmp/p0-ABCdef",
    filename = "example.tar.zst";
  const call = {
    parent: "/app/.vscode-test/vscode-linux-x64-1.134.0/code",
    binary: root + "/bin/ruyi",
  };
  const install = {
    ...call,
    started: 25,
    args: [
      "--porcelain",
      "install",
      category + "/" + name + "(==" + version + ")",
    ],
    ...(cancel
      ? { event: "exec", pid: 31, observer: 32, marker: "31-25000000001" }
      : { outage: false, exit: 0, elapsed: 28, fetcher: "requests" }),
  };
  const list = (installed: boolean) =>
    JSON.stringify({
      ...pkg,
      ty: "pkglistoutput-v1",
      vers: [
        {
          semver: version,
          remarks: ["latest"],
          is_installed: installed,
          is_downloaded: installed,
          download_size_host_bytes: total,
          pm: {
            metadata: { desc: "test" },
            binary: [{ host: "x86_64" }],
            distfiles: [{ name: filename, size: total }],
          },
        },
      ],
    });
  const lines = (entries: any[]) =>
    entries.map((e) => JSON.stringify(e)).join("\n") + "\n";
  const files: Record<string, string> = {
    "before.jsonl": list(false),
    "afterInstall.jsonl": list(!cancel),
    "afterRefreshCli.jsonl": list(!cancel),
    "calls.jsonl": lines([
      {
        ...call,
        started: 1,
        elapsed: 2,
        args: ["--porcelain", "list", "--name-contains", ""],
        exit: 0,
      },
      install,
    ]),
    "install.stderr": lines([
      {
        ty: "downloadrequest-v1",
        req_id,
        url: "https://example.invalid/" + filename,
        dest_path: root + "/home/.cache/ruyi/distfiles/" + filename,
      },
      ...records,
      ...(cancel ? [] : [progress(51, total, true)]),
    ]),
  };
  return {
    a,
    files,
    check: () => verifyOriginalObservations(id, a, (n) => files[n]),
  };
}

test("I312 distinguishes a proven cancellation misreported as failure from missing details", () => {
  const { a, check } = fixture("I312");
  assert.deepEqual(originalFaults("I312", a), ["#312 主动取消显示安装失败"]);
  check();
  for (const change of [
    { detailsClicked: false },
    { cancelTarget: [] },
    { details: "Other failure", text: "Other failure" },
    { cancelAt: 29 },
    { detailsAt: 50 },
    { afterInstall: undefined },
    { errors: [{ stage: "readNotice" }] },
  ])
    assert.throws(() => originalFaults("I312", { ...a, ...change }), Blocked);
  const correct = {
    ...a,
    cancelNotice: "Installation cancelled",
    notices: [...a.notices.slice(0, 2), "Installation cancelled"],
    terminal: [],
  };
  assert.deepEqual(originalFaults("I312", correct), []);
  assert.ok(
    originalFaults("I312", {
      ...correct,
      afterInstall: { installed: true, downloaded: true },
      afterRefreshCli: { installed: true, downloaded: true },
    }).length,
  );
});

test("I313 needs a real progress notice, matching row and completed install including the package label", () => {
  const { a, check } = fixture("I313");
  assert.deepEqual(originalFaults("I313", a), [
    "#313 安装中仍显示可用安装按钮",
  ]);
  check();
  for (const change of [
    { stillRunning: false },
    { duringNotices: [] },
    { rowAt: 50 },
    { busy: true },
    { during: undefined },
    { activeTransfer: { ...a.activeTransfer, req_id: "unrelated" } },
    { activeBytes: [0, 1] },
  ])
    assert.throws(() => originalFaults("I313", { ...a, ...change }), Blocked);
  const ok = {
    ...a,
    busy: true,
    during: {
      ...a.during,
      busy: true,
      html: a.during.html.replace("Description", "Installing..."),
    },
  };
  assert.deepEqual(originalFaults("I313", ok), []);
  assert.ok(
    originalFaults("I313", {
      ...ok,
      afterRefresh: {
        ...a.afterRefresh,
        label: a.package.name + "(2 versions)",
      },
    }).length,
  );
});

for (const id of ["I312", "I313"] as const)
  test(
    id +
      " rejects missing or contradictory CLI, target, transfer and terminal records",
    () => {
      for (const [file, from, to] of [
        ["calls.jsonl", "--porcelain", "--other"],
        ["calls.jsonl", "(==", "(>="],
        ["calls.jsonl", '"started":25', '"started":40'],
        [
          "calls.jsonl",
          ...(id === "I312"
            ? ['"observer":32', '"observer":31']
            : ['"exit":0,"elapsed":28', '"exit":1,"elapsed":28']),
        ],
        ["install.stderr", "example.tar.zst", "another.tar.zst"],
        ["install.stderr", '"progress_bytes":2048', '"progress_bytes":1024'],
        ["install.stderr", '"t":33000000', '"t":46000000'],
        [
          "afterRefreshCli.jsonl",
          '"is_installed":' + (id === "I313"),
          '"is_installed":' + (id === "I312"),
        ],
      ]) {
        const { files, check } = fixture(id);
        assert.ok(files[file].includes(from));
        files[file] = files[file].replace(from, to);
        assert.throws(check);
      }
      const { files, check } = fixture(id);
      if (id === "I313")
        files["install.stderr"] =
          files["install.stderr"].trim().split("\n").slice(0, -1).join("\n") +
          "\n";
      else
        files["install.stderr"] +=
          fixture("I313").files["install.stderr"].trim().split("\n").at(-1) +
          "\n";
      assert.throws(check);
    },
  );
