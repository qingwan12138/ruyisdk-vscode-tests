// Keep source and offline installation tests separate from the command palette probe.
export function issueRoute(id: string) {
  if (id === "SDK-308") return "palette";
  if (["BUILD-01", "BUILD-02", "PKG-03"].includes(id)) return "install";
}
