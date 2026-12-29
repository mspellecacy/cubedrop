#!/bin/sh
# Builds the browser version and puts it online: replaces the gh-pages branch, which GitHub Pages serves.
set -eu
cd "$(dirname "$0")/.."
tools/web.sh
touch dist/.nojekyll
GIT_INDEX_FILE=$(mktemp -u)
export GIT_INDEX_FILE
trap 'rm -f "$GIT_INDEX_FILE"' EXIT
git --work-tree=dist add -Af .
page=$(git commit-tree "$(git write-tree)" -m "Browser build of $(git rev-parse --short HEAD)")
git push --force origin "$page:refs/heads/gh-pages"
