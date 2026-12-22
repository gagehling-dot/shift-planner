#!/bin/bash
# Builds the Mac widget with Xcode and puts it in ~/Applications.   mac/build.sh test  only draws example pictures.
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
  SYMROOT="$PWD/build/out" OBJROOT="$PWD/build/obj" CURRENT_PROJECT_VERSION="$(date +%y%m%d%H%M)" build
APP="$HOME/Applications/Shift Planner Widget.app"
LS=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
mkdir -p "$HOME/Applications"
pkill -f "$APP/Contents/MacOS/" || true
rm -rf "$APP"
"$LS" -u "$PWD/build/out/Release/Shift Planner Widget.app" || true # macOS should only know the installed copy
mv "build/out/Release/Shift Planner Widget.app" "$APP"
"$LS" -f "$APP"
echo "Installed: $APP"
