#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
for tool in git gh; do command -v "$tool" >/dev/null || { echo "Install $tool first: sudo apt install git gh" >&2; exit 1; }; done
gh auth status --hostname github.com
owner=$(gh api user --jq .login)
repo="$owner/marketticker"
visibility=${1:---private}
case "$visibility" in --private|--public) ;; *) echo 'Usage: bash bootstrap-github.sh [--private|--public]' >&2; exit 1;; esac
if [[ -e .git ]]; then echo 'A Git repository already exists here. Refusing to overwrite it; inspect git remote -v and git status.' >&2; exit 1; fi
if gh repo view "$repo" >/dev/null 2>&1; then echo "Repository $repo already exists. Refusing to overwrite it." >&2; exit 1; fi
printf 'Creating %s (%s)\n' "$repo" "$visibility"
git init -b main
git add .
git commit -m 'Initial MarketTicker v0.1.0 release'
gh auth setup-git --hostname github.com
gh repo create "$repo" "$visibility" --description 'Windows-inspired GNOME Shell stock ticker for GNOME 42–50' --source=. --remote=origin --push
tag="v$(cat VERSION)"
git tag -a "$tag" -m "MarketTicker $tag"
git push origin "$tag"
printf '\nRepository: https://github.com/%s\nReleases: https://github.com/%s/releases\n' "$repo" "$repo"
