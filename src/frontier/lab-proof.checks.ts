import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { labProof, verifyLab, type LabKind } from "./lab-proof";

test("invalid laboratory identity or missing offline runs cannot create an Actions cache", async () => {
  const absent = "9999999999999999",
    dir = join("reports", "p3-actions", absent);
  assert.equal(fs.existsSync(dir), false);
  await assert.rejects(labProof(absent, "X003"));
  for (const id of ["../999999999", "", "1", "999999999/..", "51949103759\n"])
    await assert.rejects(labProof(id, "S018"), assert.AssertionError);
  await assert.rejects(
    labProof(absent, "../S018" as LabKind),
    assert.AssertionError,
  );
  assert.equal(fs.existsSync(dir), false);
});

test("a workflow conclusion alone cannot establish any laboratory result", () => {
  const context = {
    run: "9999999999",
    repository: "qingwan12138/ruyisdk-vscode-tests",
    workflow: "p3-replay",
    commit: "0".repeat(40),
    conclusion: "success",
  };
  for (const kind of ["S018", "S023", "S053", "X002", "X003"] as const) {
    const ctx = {
      ...context,
      title:
        "P3 verify lab " + kind + " " + "0".repeat(16) + "-" + context.commit,
    };
    assert.throws(() => verifyLab(ctx, kind, new Map()), /缺少实验原件/);
    assert.throws(
      () => verifyLab({ ...ctx, workflow: "p0" }, kind, new Map()),
      assert.AssertionError,
    );
    assert.throws(
      () =>
        verifyLab({ ...ctx, title: ctx.title.slice(0, -1) }, kind, new Map()),
      assert.AssertionError,
    );
  }
});

// Keep the large real logs outside the repository. Run this file directly with
// --artifacts on the evidence host. Every listed original must then be present.
// All mutations below apply exclusively to in-memory copies.
const samples = [
  [
    "51948419157",
    "S018",
    9,
    "blocked",
    "b5209a50742f585f7d3cecf21622659b42ab463ea060b03775013a9bf50f4414",
  ],
  [
    "51949103759",
    "S018",
    18,
    "passed",
    "445b15c63bf07eb9b605da26c2b976acf19ca7f1900eabb9eb19b47fd73b0672",
  ],
  [
    "51949077780",
    "S023",
    3,
    "failed",
    "864ad274b04d44726819958f338861f97572b61610b1add0443c2e9afa9492c4",
  ],
  [
    "51949875754",
    "S023",
    3,
    "failed",
    "ccd5c9f5448cd344bd745d20daf759fb7f586cdec60afb4f3929fb1fec42ea27",
  ],
  [
    "51952113620",
    "X002",
    10,
    "passed",
    "74a1721ffd0790ccafe6a42ec824d7b503afeafb50fd971ea6415849fa8e1963",
  ],
  [
    "51955017571",
    "X003",
    4,
    "blocked",
    "f37cfd37bed3e7187786345bfe81fe972f6b6cea5db48f042ef957d4b98efd51",
  ],
  [
    "51955939700",
    "X003",
    6,
    "blocked",
    "94ffcfffbca090d5e25729c8cae1c341bb6c32d2dbd47802d712cd2a5121bf61",
  ],
  [
    "51956773227",
    "X003",
    9,
    "passed",
    "725635ba6673807724f402a048e85fcc3d50f0fc784afdd400a8558411c728a2",
  ],
  [
    "51959970446",
    "S053",
    9,
    "failed",
    "44e5915121f6c7300cf8e4ce1b91f51ae8e9996fc2ac7cb4f6b9ffbc1d335992",
  ],
  [
    "51961448568",
    "S053",
    9,
    "passed",
    "0322aa2910970496e3f30ab352ae32032b54db84fee7d9fdf7e55b1623d15e6e",
  ],
] as const;

if (process.argv.includes("--artifacts"))
  for (const [run, kind, count, status, seal] of samples) {
    test(
      kind +
        " " +
        run +
        " checks original files and rejects contradictory raw observations",
      async () => {
        const got = await labProof(run, kind);
        assert.deepEqual(
          [got.run, got.kind, got.files, got.sha256],
          [run, kind, count, seal],
        );
        assert.deepEqual(
          got.rows.map((r) => r.status),
          Array(kind === "X002" ? 4 : 1).fill(status),
        );
        assert.doesNotMatch(
          JSON.stringify(got),
          /\/tmp\/|\/home\/|\\Users\\|\/bin\/|\/reports\//i,
        );
        if (kind === "X002")
          assert.match(got.rows[3].detail, /131072.*\.ruyi-tmpdr9nbsk5/);
        const base = join("reports", "p3-actions", run),
          artifact = join(base, "p3-lab-" + kind);
        const ctx = JSON.parse(
          fs.readFileSync(join(base, "context.json"), "utf8"),
        );
        const files = new Map<string, Buffer>();
        for (const x of fs
          .readdirSync(artifact, { recursive: true, encoding: "utf8" })
          .reverse()) {
          const file = join(artifact, x);
          if (fs.lstatSync(file).isFile())
            files.set(x.replaceAll("\\", "/"), fs.readFileSync(file));
        }
        const read = (change: ReadonlyMap<string, Buffer>) =>
          verifyLab(ctx, kind, change);
        assert.deepEqual(
          read(files),
          got,
          "path ordering cannot affect the digest",
        );
        assert.throws(() =>
          verifyLab(
            {
              ...ctx,
              conclusion: ctx.conclusion === "success" ? "failure" : "success",
            },
            kind,
            files,
          ),
        );
        assert.throws(() =>
          verifyLab({ ...ctx, commit: "f".repeat(40) }, kind, files),
        );
        assert.throws(() =>
          verifyLab({ ...ctx, run: "99999999999" }, kind, files),
        );
        for (const path of files.keys()) {
          const copy = new Map(files);
          copy.delete(path);
          assert.throws(() => read(copy), "required file " + path);
        }
        const mutate = (suffix: string, edit: (raw: string) => string) => {
          const copy = new Map(files);
          for (const [path, bytes] of files) {
            if (!path.endsWith(suffix)) continue;
            const changed = edit(bytes.toString());
            assert.notEqual(changed, bytes.toString());
            copy.set(path, Buffer.from(changed));
          }
          assert.throws(() => read(copy), suffix);
        };
        const change = (mutation: (obj: any) => void) =>
          mutate("/results.json", (s) => {
            const v = JSON.parse(s);
            mutation(v);
            return JSON.stringify(v);
          });
        change((r) => (r.status = status === "passed" ? "failed" : "passed"));
        if (kind === "S053") {
          change((r) => (r.session = "replaced"));
          change((r) => (r.actual.frames[0].sha256 = "0".repeat(64)));
          const copy = new Map(files);
          const key = "update-host/prompt.png";
          const corrupted = Buffer.from(copy.get(key)!);
          corrupted[100] ^= 1;
          copy.set(key, corrupted);
          assert.throws(() => read(copy));
        } else if (kind === "S018") {
          change((r) => (r.rows[0].trial.restored = "first"));
          const key = "content-host/en-board-error.png";
          const copy = new Map(files),
            b = Buffer.from(copy.get(key)!);
          b[100] ^= 1;
          copy.set(key, b);
          assert.throws(() => read(copy));
          mutate("/zh-cn.json", (s) => s.replace('"language"', '"unknown"'));
          if (status === "passed")
            mutate("/zh-cn-start-1.json", (s) =>
              s.replace("restartForLanguage", "deleted"),
            );
        } else {
          change((r) => (r.ruyi.sha256 = "0".repeat(64)));
          mutate("/preflight.jsonl", (s) => s.replace("wlink", "swapped"));
          if (kind === "S023") {
            mutate("/raw.log", (s) =>
              s.replace("Bad function name", "Unknown error"),
            );
            change((r) => (r.rows[1].status = "passed"));
            change(
              (r) => (r.reproducedOutsidePlugin = !r.reproducedOutsidePlugin),
            );
          } else {
            change((r) => (r.cleaned = false));
            mutate("/seed.jsonl", (s) =>
              s.replace("--fetch-only", "--install"),
            );
            if (kind === "X002") {
              mutate("/X002-1-limit.log", (s) => s.replace("EFBIG", "ENOSPC"));
              mutate("/X002-2.jsonl", (s) =>
                s.replace("TOMLDecodeError", "UnknownError"),
              );
              mutate("/X002-3.jsonl", (s) =>
                s.replace("downloadrequest-v1", "other-event"),
              );
              mutate("/X002-4.jsonl", (s) => s.replace("SIGKILL", "SIGTERM"));
              change((r) => (r.rows[3].actual.after.partial = []));
              change((r) => (r.rows[0].actual.limit.errno = "ENOSPC"));
            } else if (files.has("space/launch.jsonl")) {
              mutate("/launch.jsonl", (s) =>
                s.replace("--uid=1001", "--uid=0"),
              );
              change((r) => (r.actual.restored.ns = "mnt:[0]"));
              if (files.has("space/kernel.strace")) {
                mutate("/kernel.strace", (s) =>
                  s.replaceAll("ENOSPC", "EFBIG"),
                );
                mutate("/limited.jsonl", (s) => s.replace("strace", "echo"));
                mutate("/recovery.jsonl", (s) => s.replace("install", "list"));
                change((r) => (r.actual.file.sha = "f".repeat(64)));
                change((r) => (r.actual.canExecute = false));
                // Even a coordinated rewrite of the report and unit receipt
                // must fail if the raw observation contradicts the verdict.
                for (const edit of [
                  (u: any) =>
                    (u.atInstall.mountinfo = u.atInstall.mountinfo.replace(
                      "uid=1001",
                      "uid=0",
                    )),
                  (u: any) =>
                    (u.atQuery.mountinfo = u.atQuery.mountinfo.replace(
                      "size=128k",
                      "size=256k",
                    )),
                  (u: any) => (u.final.ns = "mnt:[999]"),
                  (u: any) => (u.after.installed = ["incorrect"]),
                  (u: any) => (u.after.entries = [".ruyi-unfinished"]),
                  (u: any) => (u.attempt.exit = 0),
                ]) {
                  const copy = new Map(files);
                  for (const key of ["space/unit.json", "space/results.json"]) {
                    const value = JSON.parse(copy.get(key)!.toString());
                    edit(
                      key === "space/unit.json" ? value : value.actual.limited,
                    );
                    copy.set(key, Buffer.from(JSON.stringify(value)));
                  }
                  assert.throws(() => read(copy));
                }
              } else
                mutate("/unit.json", (s) => s.replace("error", "suppressed"));
            } else change((r) => (r.actual.before.entries = []));
          }
        }
        assert.deepEqual(await labProof(run, kind), got);
      },
    );
  }
