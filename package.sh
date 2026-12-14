#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
version=$(cat VERSION)
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo 'Invalid VERSION'; exit 1; }
if [[ ${GITHUB_REF_TYPE:-} == tag && ${GITHUB_REF_NAME:-} != "v$version" ]]; then echo 'Tag must match VERSION'; exit 1; fi
python3 build.py
mkdir -p release
base="marketticker-v$version"
cp dist/marketticker-legacy.zip "release/$base-gnome42-44.zip"
cp dist/marketticker-modern.zip "release/$base-gnome45-50.zip"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/$base/dist"
cp README.md VERSION build.py core.js ui.js prefs-common.js stylesheet.css test.js install.sh org.gnome.shell.extensions.marketticker.gschema.xml "$tmp/$base/"
cp dist/*.zip "$tmp/$base/dist/"
tar -czf "release/$base.tar.gz" -C "$tmp" "$base"
(cd release && sha256sum "$base"* > SHA256SUMS)
