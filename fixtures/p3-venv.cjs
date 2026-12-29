// Only the isolated P3 wizard probes write this marker into their temporary copy.
// Every deliberate error or simulated creation is recorded. Nothing is installed.
const fs = require("node:fs");
module.exports = function (args) {
  const kind = fs.readFileSync(__dirname + "/p3-wizard", "utf8");
  const trace = __dirname + "/p3-queries.jsonl";
  const row = (name, versions) => ({
    ty: "pkglistoutput-v1",
    category: name === "qemu" ? "emulator" : "toolchain",
    name,
    vers: versions.map(([v, binary, compatible]) => ({
      semver: v + ".0.0",
      remarks: binary ? ["installed"] : ["no-binary-for-current-host"],
      pm: {
        toolchain: {
          included_sysroot: true,
          quirks: compatible ? ["A", "B"] : ["A"],
        },
      },
    })),
  });
  const record = (reply, code = 0) => {
    fs.appendFileSync(
      trace,
      JSON.stringify({ kind, args, reply, code, at: Date.now() }) + "\n",
    );
    if (code) {
      console.error(reply);
      process.exitCode = code;
    } else if (reply) console.log(reply);
    return true;
  };
  if (args.includes("entity") && args.includes("profile-v1")) {
    if (kind === "S069") return record("P3_QUERY_PROFILE", 1);
    const profile = (id, features) =>
      JSON.stringify({
        data: {
          "profile-v1": {
            id,
            display_name: id,
            needed_toolchain_quirks: features,
          },
        },
      });
    if (kind === "S066")
      return record(
        [
          profile("generic", ["A", "B", "C"]),
          profile("standard", ["A", "B"]),
        ].join("\n"),
      );
    return record(profile("generic", ["A", "B"]));
  }
  if (args.includes("list") && args.includes("--category-is")) {
    const category = args[args.indexOf("--category-is") + 1];
    if (category === "toolchain") {
      if (kind === "S070") return record("P3_QUERY_TOOLCHAIN", 1);
      if (kind === "S072") {
        const once = __dirname + "/p3-requested";
        if (fs.existsSync(once)) return record("P3_QUERY_SYSROOT", 1);
        fs.writeFileSync(once, "1", { flag: "wx" });
      }
      if (kind === "empty") return record("");
      if (kind === "foreign")
        return record(JSON.stringify(row("gnu", [[3, false, true]])));
      return record(
        [
          row("gnu", [
            [3, false, true],
            [2, true, true],
            [1, true, true],
          ]),
          row("llvm", [[7, true, true]]),
          ...(kind === "S068" ? [row("clang", [[9, true, true]])] : []),
          row("partial", [[8, true, false]]),
        ]
          .map((o) => JSON.stringify(o))
          .join("\n"),
      );
    }
    if (category === "emulator") {
      if (kind === "S071") return record("P3_QUERY_EMULATOR", 1);
      return record(JSON.stringify(row("qemu", [[1, true, true]])));
    }
  }
  if (args.includes("venv")) {
    if (kind === "S073") {
      console.error("28 1.9M 28 544k 0 0 123 0 0:00:10 0:00:05 0:00:05 123k");
      setTimeout(() => record("P3_CREATE_FAILURE p3-first", 1), 2600);
      return true;
    }
    if (!["S067", "retry-create"].includes(kind))
      return record("P3_UNEXPECTED_CREATION", 2);
    return record("P3_SIMULATED_SUCCESS");
  }
  return false;
};
