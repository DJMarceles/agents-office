#!/bin/bash
# Builds the Mac app on your own Mac and puts it in Applications:  mac-app/install.sh [another folder]
# Needs macOS 14 or newer and Apple's command line tools (xcode-select --install). Nothing is downloaded.
# You run this once. Updating the office (git pull) does not need a new app, and every new build makes macOS ask for its permissions again.
set -euo pipefail
case "${1:-}" in ""|/*) ;; *) set -- "$PWD/$1";; esac      # a folder is meant from where you are now
cd "$(dirname "$0")"
OFFICE="$(cd .. && pwd -P)"
NAME="Agents Office"; ID="local.agents-office"

[ "$(uname)" = Darwin ] || { echo "The app only exists for macOS. Elsewhere, use ./start.command and your browser."; exit 1; }
[ "$(sw_vers -productVersion | cut -d. -f1)" -ge 14 ] || { echo "The app needs macOS 14 or newer. On this Mac, use start.command."; exit 1; }
xcrun --find swiftc >/dev/null 2>&1 || { echo "Apple's command line tools are missing. Run this first, then try again:  xcode-select --install"; exit 1; }

if [ $# -gt 0 ]; then DEST="$1"; elif [ -w /Applications ]; then DEST=/Applications; else DEST="$HOME/Applications"; fi
mkdir -p "$DEST"
APP="$DEST/$NAME.app"
if [ -e "$APP" ]; then
  [ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Contents/Info.plist" 2>/dev/null)" = "$ID" ] || { echo "$APP is another app. Nothing was changed."; exit 1; }
  LITERAL="$(printf %s "$APP" | sed 's/[][(){}.*+?^$|\]/\\&/g')"      # pgrep reads a pattern: brackets in a folder name are just brackets
  if pgrep -f "$LITERAL/Contents/MacOS/" >/dev/null; then echo "$NAME is open. Quit it first (Cmd+Q), then run this again."; exit 1; fi
fi

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
NEW="$TMP/$NAME.app"
mkdir -p "$NEW/Contents/MacOS" "$NEW/Contents/Resources" "$TMP/AppIcon.iconset"
for n in 16 32 128 256 512; do
  sips -z $n $n icon-1024.png --out "$TMP/AppIcon.iconset/icon_${n}x${n}.png" >/dev/null
  sips -z $((n * 2)) $((n * 2)) icon-1024.png --out "$TMP/AppIcon.iconset/icon_${n}x${n}@2x.png" >/dev/null
done
iconutil -c icns "$TMP/AppIcon.iconset" -o "$NEW/Contents/Resources/AppIcon.icns"
cp -R nl.lproj "$NEW/Contents/Resources/"
cp Info.plist "$NEW/Contents/"
plutil -replace OfficeFolder -string "$OFFICE" "$NEW/Contents/Info.plist"      # the app opens the office from this folder
echo "Building the app, this takes a minute…"
xcrun swiftc -swift-version 5 -O -target "$(uname -m)-apple-macos14.0" main.swift -o "$NEW/Contents/MacOS/$NAME"
SAID="$(codesign --force --sign - "$NEW" 2>&1 && codesign --verify --strict "$NEW" 2>&1)" || { echo "$SAID"; echo "macOS could not sign the new app. Nothing was changed."; exit 1; }
# Swap: the app you have only goes away once the new one is in its place.
STAGE="$DEST/.$NAME.new"; OLD="$DEST/.$NAME.old"
trap 'rm -rf "$TMP" "$STAGE"' EXIT
rm -rf "$STAGE"
mv "$NEW" "$STAGE"
if [ -e "$APP" ]; then rm -rf "$OLD"; mv "$APP" "$OLD"; fi
mv "$STAGE" "$APP" || { [ ! -e "$OLD" ] || mv "$OLD" "$APP"; echo "The new app could not be put in place. The one you had is still there."; exit 1; }
rm -rf "$OLD"
# Swapped.
echo "Ready: $APP"
echo "It opens the office in: $OFFICE"
case "$OFFICE/" in "$HOME/Documents/"*|"$HOME/Desktop/"*|"$HOME/Downloads/"*|"$HOME/Library/Mobile Documents/"*)
  echo "Your office is in a folder that macOS protects. The first time, macOS asks whether the app may open it: click Allow.";; esac
[ $# -gt 0 ] || open "$APP"
