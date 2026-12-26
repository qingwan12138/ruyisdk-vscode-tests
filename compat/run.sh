#!/usr/bin/env bash
set -euo pipefail
mkdir -p reports
extension_version=$VERSION
if [[ "$DISTRO" == macos-15-arm64 ]]; then
  # Keep Electron IPC socket paths below the Darwin limit.
  export TMPDIR=/tmp
  sw_vers | tee reports/os-release
  [[ "$(uname -sm)" == "Darwin arm64" && "$(sw_vers -productVersion)" == 15.* ]]
else
  cp /etc/os-release reports/os-release
  . /etc/os-release
  echo "Testing $ID ${VERSION_ID:-rolling} on $(uname -m)"
  case "$DISTRO" in
    arch) [[ "$ID" == arch && "$(uname -m)" == x86_64 ]] ;;
    ubuntu-24.04-arm64) [[ "$ID-$VERSION_ID" == ubuntu-24.04 && "$(uname -m)" == aarch64 ]] ;;
    *) [[ "$(uname -m)" == x86_64 && "${ID,,}-$VERSION_ID" == "$DISTRO" ]] ;;
  esac
fi
export ImageOS="$DISTRO"
node -v
export P1_RELEASE_CACHE=1
if [[ "$DISTRO" == macos-* ]]; then
  echo "Native macOS display"
elif [[ "$DISTRO" != openeuler-* ]]; then
display_file=$(mktemp)
Xvfb -displayfd 3 -screen 0 1600x1000x24 -nolisten tcp 3>"$display_file" 2>reports/xvfb.log &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; rm -f "$display_file"' EXIT
for i in {1..100}; do
  [[ -s "$display_file" ]] && break
  sleep .1
done
[[ -s "$display_file" ]]
export DISPLAY=":$(cat "$display_file")"
else
  test -r "$XAUTHORITY" && test -n "$DISPLAY" || exit 1
fi
cases=(host:HOST ui:PKG-271 cli:CLI-PKG ui:PKG-04)
if [[ "$DISTRO" == macos-15-arm64 ]]; then
  cases=(host:HOST ui:PKG-271 ui:PKG-MAC)
elif [[ "$PROFILE" == extended ]]; then
  cases+=(ui:SDK-DOWNLOAD ui:VENV-03)
fi
if [[ "$PROFILE" == full ]]; then
  node dist/platformPlan.js >reports/full.txt
  cases=()
  while IFS= read -r entry; do cases+=("$entry"); done <reports/full.txt
  [[ ${#cases[@]} -gt 0 ]]
elif [[ "$PROFILE" == release ]]; then
  cases=()
  while IFS= read -r entry; do cases+=("$entry"); done < <(node -e 'console.log(require("./compat/release.json")[process.env.DISTRO.startsWith("macos")?"mac":"linux"].join("\n"))')
  [[ ${#cases[@]} -gt 0 ]]
fi
if [[ -n "${CASE_ID:-}" ]]; then
  found=()
  [[ "$CASE_ID" =~ ^[A-Z0-9-]+(,[A-Z0-9-]+){0,3}$ ]]
  IFS=, read -ra requested <<< "$CASE_ID"
  for entry in "${cases[@]}"; do
    for id in "${requested[@]}"; do
      if [[ "${entry#*:}" == "$id" ]]; then found+=("$entry"); fi
    done
  done
  [[ ${#found[@]} == ${#requested[@]} ]]
  [[ $(printf '%s\n' "${found[@]}" | sort -u | wc -l) -eq ${#found[@]} ]]
  cases=("${found[@]}")
fi
printf '%s\n' "${cases[@]}" > reports/expected.txt
rc=0
trials=${TRIALS:-1}
[[ "$trials" == 1 || ( "$trials" == 3 && -n "${CASE_ID:-}" ) ]]
for ((trial=1; trial<=trials; trial++)); do
for entry in "${cases[@]}"; do
  export P3_TRIAL=$trial
  echo "::group::$DISTRO $entry trial $trial"
  node dist/cli.js "${entry%:*}" --version "$extension_version" --backend real --ruyi-version "$RUYI" --case "${entry#*:}" || rc=1
  echo '::endgroup::'
done
done
exit "$rc"
