#!/usr/bin/env bash
# Bring upstream canary into the fork without touching fork/main directly.
# Result: local+remote `canary` == upstream canary, and a branch sync/<date>
# containing fork/main merged with canary, ready for a PR into fork/main.
set -euo pipefail

UPSTREAM_URL="https://github.com/toeverything/AFFiNE.git"
date_tag="$(date +%Y-%m-%d)"
branch="sync/${date_tag}"

git remote get-url upstream >/dev/null 2>&1 || git remote add upstream "$UPSTREAM_URL"

if [ -n "$(git status --porcelain)" ]; then
  echo "Arbeitsverzeichnis nicht sauber, bitte erst committen oder stashen." >&2
  exit 1
fi

git fetch upstream canary
git fetch origin canary fork/main

git checkout -B canary upstream/canary
git push origin canary

git checkout -B "$branch" origin/fork/main
if git merge --no-ff -m "chore(fork): merge upstream canary ${date_tag}" canary; then
  echo "Merge ohne Konflikte. Weiter: git push -u origin ${branch} und PR nach fork/main öffnen."
else
  echo "Konflikte im Merge. Lösen, committen, dann git push -u origin ${branch} und PR nach fork/main." >&2
  exit 2
fi
