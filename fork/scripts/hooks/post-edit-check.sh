#!/usr/bin/env bash
# Claude Code PostToolUse hook: format and lint the file that was just edited.
# Reads the hook payload (JSON) from stdin. Exit code 2 feeds stderr back to Claude.
set -uo pipefail

root="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}"
file="$(node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);process.stdout.write((j.tool_input&&j.tool_input.file_path)||"")}catch{}})')"

case "$file" in
  *.ts|*.tsx|*.js|*.mjs|*.cjs|*.jsx) ;;
  *) exit 0 ;;
esac
[ -f "$file" ] || exit 0

cd "$root" || exit 0
if command -v yarn >/dev/null 2>&1 && yarn --version 2>/dev/null | grep -q '^4'; then
  Y=(yarn)
else
  Y=(node .yarn/releases/yarn-4.18.0.cjs)
fi

"${Y[@]}" oxfmt --write "$file" >/dev/null 2>&1
if ! out="$("${Y[@]}" oxlint --deny-warnings "$file" 2>&1)"; then
  echo "oxlint reported problems in $file:" >&2
  echo "$out" | tail -40 >&2
  exit 2
fi
exit 0
