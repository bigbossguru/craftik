#!/usr/bin/env bash
# Next semantic version tag.
# Usage: next-version.sh <last tag, e.g. v1.2.3, or empty for none> <major|minor|patch>
set -euo pipefail

last="${1:-}"
bump="${2:?bump type required: major, minor or patch}"
[[ -z "$last" ]] && last="v0.0.0"

if [[ ! "$last" =~ ^v([0-9]+)\.([0-9]+)\.([0-9]+)$ ]]; then
  echo "not a vX.Y.Z tag: $last" >&2
  exit 1
fi
major="${BASH_REMATCH[1]}" minor="${BASH_REMATCH[2]}" patch="${BASH_REMATCH[3]}"

case "$bump" in
  major) major=$((major + 1)); minor=0; patch=0 ;;
  minor) minor=$((minor + 1)); patch=0 ;;
  patch) patch=$((patch + 1)) ;;
  *) echo "unknown bump: $bump" >&2; exit 1 ;;
esac

echo "v${major}.${minor}.${patch}"
