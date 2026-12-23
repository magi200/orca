#!/usr/bin/env bash
# Wraps the unsigned app as an IPA. Ad-hoc signatures only carry the entitlements a sideload tool reads.
set -euo pipefail
app="$1" ios_dir="$2" out="$3" version="$4"
bundle=io.github.magi200.orca
group="group.$bundle"
plist() { /usr/libexec/PlistBuddy -c "Print :$2" "$1/Info.plist"; }

widget="$app/PlugIns/ExpoWidgetsTarget.appex"
test "$(plist "$app" CFBundleIdentifier)" = "$bundle"
test "$(plist "$app" CFBundleShortVersionString)" = "$version"
test "$(plist "$widget" CFBundleIdentifier)" = "$bundle.ExpoWidgetsTarget"
test -s "$app/main.jsbundle"
# Xcode's preview libraries sit where sideload tools do not look for code to sign.
if find "$app" -name '*.debug.dylib' -o -name '__preview.dylib' | grep .; then echo '::error::Debug libraries in the app'; exit 1; fi

find "$app/Frameworks" -maxdepth 1 \( -name '*.framework' -o -name '*.dylib' \) -print0 2>/dev/null |
  xargs -0 -I{} codesign --force --sign - --timestamp=none {}
codesign --force --sign - --timestamp=none --entitlements "$(find "$ios_dir/ExpoWidgetsTarget" -name '*.entitlements' | head -1)" "$widget"
codesign --force --sign - --timestamp=none --entitlements "$(find "$ios_dir/Orca" -name '*.entitlements' | head -1)" "$app"
codesign --verify --deep --strict "$app"
for item in "$app" "$widget"; do
  entitlements="$(codesign -d --entitlements - --xml "$item" 2>/dev/null | plutil -convert json -o - -)"
  echo "$(basename "$item"): $entitlements"
  grep -q "$group" <<<"$entitlements"
  if grep -Eq 'aps-environment|com\.stably' <<<"$entitlements"; then echo '::error::Unexpected entitlement'; exit 1; fi
done

mkdir -p "$out"
stage="$(mktemp -d)"
mkdir "$stage/Payload"
ditto "$app" "$stage/Payload/Orca.app"
(cd "$stage" && zip -q -r -y - Payload) > "$out/orca-ios-unsigned.ipa"
plutil -convert json -o "$out/ios-info.json" "$app/Info.plist"
ls -l "$out"
