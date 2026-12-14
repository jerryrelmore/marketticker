#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
if [[ $EUID -eq 0 ]]; then echo 'Run as your desktop user, not with sudo.' >&2; exit 1; fi
for tool in gnome-shell gnome-extensions; do command -v "$tool" >/dev/null || { echo "Missing $tool (install GNOME Shell first)." >&2; exit 1; }; done
version=$(gnome-shell --version | grep -oE '[0-9]+' | head -n1)
case "$version" in
    42|43|44) flavor=legacy;;
    45|46|47|48|49|50) flavor=modern;;
    *) echo "Unsupported GNOME Shell version: $version" >&2; exit 1;;
esac
# Git checkouts always build from the checked-out source, not stale archives.
if [[ -e .git || ! -f "dist/marketticker-$flavor.zip" ]]; then
    for tool in python3 glib-compile-schemas; do
        command -v "$tool" >/dev/null || { echo "Missing $tool. Run: sudo apt install python3 libglib2.0-bin" >&2; exit 1; }
    done
    python3 build.py
fi
uuid=marketticker@local
printf 'GNOME Shell %s: installing %s build\n' "$version" "$flavor"
if gnome-extensions list --enabled | grep -Fxq "$uuid"; then gnome-extensions disable "$uuid"; fi
gnome-extensions install --force "dist/marketticker-$flavor.zip"
if gnome-extensions enable "$uuid"; then
    echo 'MarketTicker installed. If not visible, log out and back in, then run: gnome-extensions enable marketticker@local'
else
    echo 'MarketTicker installed. Log out and back in, then run: gnome-extensions enable marketticker@local'
fi
