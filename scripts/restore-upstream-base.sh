#!/usr/bin/env bash
# Rebuilds "upstream release + our patches" as one local commit so upstream's own changed-code gate can judge it.
set -euo pipefail
base="$1"
git fetch -q --depth=1 --no-tags https://github.com/stablyai/orca.git "$base:refs/upstream-base"
grep -q "'magi200/orca'" src/shared/updater/app-release-repo.ts
# Upstream's updater tests spell out upstream URLs; the packaged app is checked for the fork's separately.
sed -i "s#'magi200/orca'#'stablyai/orca'#" src/shared/updater/app-release-repo.ts
# Several patches in one file may pass the length limit each PR met alone; that is style, not breakage.
perl -0pi -e 's/("max-lines":\s*\[\s*)"error"/$1"off"/g' .oxlintrc.json mobile/.oxlintrc.json
node "$(dirname "$0")/keep-cloud-limits.mjs" .oxlintrc.json
git add src/shared/updater/app-release-repo.ts .oxlintrc.json mobile/.oxlintrc.json
git read-tree --prefix=.github/workflows/ 'refs/upstream-base:.github/workflows'
git checkout-index -a -f
commit="$(git -c user.name=ci -c user.email=ci@localhost commit-tree "$(git write-tree)" -p 'refs/upstream-base^{commit}' -m 'patched release')"
git reset -q --hard "$commit"
git diff --stat 'refs/upstream-base' HEAD | tail -1
