#!/usr/bin/env bash
# Puts the server lanes' files where upstream's own merge job would, without the Mac ones.
set -euo pipefail
run="$1" lanes="$RUNNER_TEMP/orcad-prebuild-lanes"
fetch() { gh run download "$run" --repo "$GITHUB_REPOSITORY" "$@"; }
mkdir -p "$lanes"
fetch --dir "$lanes" --pattern 'orcad-prebuild-*'
rm -rf "$lanes"/orcad-prebuild-macos*
fetch --dir out/mobile-web --name orcad-mobile-web-bundle
# Each of these is a folder upstream's server build looks for by name.
for addon in windows-process-tree windows-cli-launcher windows-security windows-registry; do
  fetch --dir ".build/$addon" --name "orcad-$addon"
done
targets="$(node --disable-warning=ExperimentalWarning --input-type=module -e "
  import { ORCAD_TEMPLATE_TARGETS } from './src/shared/node-runtime/node-runtime-pin.ts'
  console.log(ORCAD_TEMPLATE_TARGETS.join(','))")"
echo "Servers to build: $targets"
[[ "$targets" == *linux-x64-glibc* && "$targets" != *darwin* ]]
node config/scripts/orcad-distribution/prebuilds/merge-orcad-prebuilds.mjs "$lanes"/*
pnpm build:orcad-prebuilds --require-slots "$targets"
pnpm build:orcad-prebuilds --require-slots linux-x64-glibc217
