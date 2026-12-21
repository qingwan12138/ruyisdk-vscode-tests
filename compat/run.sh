#!/usr/bin/env bash
set -euo pipefail
mkdir -p reports
cp /etc/os-release reports/os-release
extension_version=$VERSION
. /etc/os-release
echo "Testing $ID $VERSION_ID on $(uname -m)"
[[ "$(uname -m)" == x86_64 ]]
[[ "${ID,,}-$VERSION_ID" == "$DISTRO" ]]
export ImageOS="$DISTRO"
node -v
export P1_RELEASE_CACHE=1
if [[ "$DISTRO" != openeuler-* ]]; then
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
if [[ "$PROFILE" == extended ]]; then
  cases+=(ui:SDK-DOWNLOAD ui:VENV-03)
fi
if [[ -n "${CASE_ID:-}" ]]; then
  found=()
  for entry in "${cases[@]}"; do
    if [[ "${entry#*:}" == "$CASE_ID" ]]; then found+=("$entry"); fi
  done
  [[ ${#found[@]} == 1 ]]
  cases=("${found[@]}")
fi
printf '%s\n' "${cases[@]}" > reports/expected.txt
rc=0
for entry in "${cases[@]}"; do
  echo "::group::$DISTRO $entry"
  node dist/cli.js "${entry%:*}" --version "$extension_version" --backend real --ruyi-version "$RUYI" --case "${entry#*:}" || rc=1
  echo '::endgroup::'
done
exit "$rc"
