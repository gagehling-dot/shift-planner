#!/bin/bash
# Builds the Mac app (planner window and widget) with Xcode and puts it in ~/Applications.
# mac/build.sh test  only draws example pictures of the widget;  mac/build.sh only  builds without installing.
# It's signed for this Mac only (no Apple account), so macOS asks for calendar access again after an update.
set -euo pipefail
cd "$(dirname "$0")"
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
mkdir -p build
if [ "${1:-}" = test ]; then
  xcrun swiftc -parse-as-library -target arm64-apple-macosx26.0 Widget/{PlannerData,Look,State,Views}.swift test/render.swift -o build/render
  build/render build
  ls build/*.png
  exit
fi
xcodebuild -project ShiftWidget.xcodeproj -target ShiftPlanner -configuration Release -quiet \
  SYMROOT="$PWD/build/out" OBJROOT="$PWD/build/obj" CURRENT_PROJECT_VERSION="$(date +%y%m%d%H%M%S)" ${BENCH:+SWIFT_ACTIVE_COMPILATION_CONDITIONS="$BENCH"} build
[ "${1:-}" = only ] && { echo "Built: $PWD/build/out/Release/Shift Planner.app"; exit; }
APP="$HOME/Applications/Shift Planner.app"
OLD="$HOME/Applications/Shift Planner Widget.app" # its name until December 2026
LS=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
NEW="$PWD/build/out/Release/Shift Planner.app"
mkdir -p "$HOME/Applications"
# macOS must forget the old version and the copy in build/ first; otherwise it refuses the new widget ("Bundle version did not match").
pkill -f "$APP/Contents/" || true
pkill -f "$OLD/Contents/" || true
for A in "$NEW" "$APP" "$OLD"; do
  pluginkit -r "$A/Contents/PlugIns/ShiftWidget.appex" 2>/dev/null || true
  "$LS" -R -u "$A" 2>/dev/null || true
done
rm -rf "$APP" "$OLD"
mv "$NEW" "$APP"
rm -rf build/out/Release
"$LS" -R -f "$APP"
pluginkit -a "$APP/Contents/PlugIns/ShiftWidget.appex"
sleep 1
pkill -f "$OLD/Contents/PlugIns/" || true
pkill -f "$APP/Contents/PlugIns/" || true # it may have been started again with the old version number
# Without this, clicks in the widget do nothing: macOS hears about the removed old version late and drops the widget's click action,
# and it only takes it back from an app that has been opened once.
sleep 2
open "$APP"
sleep 4
touch "$APP"
"$LS" -R -f "$APP"
echo "Installed: $APP"
