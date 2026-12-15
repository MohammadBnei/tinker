#!/bin/sh
# Cognitive complexity ratchet (gocognit): no Go function may grow more complex than it is on the base, and a new
# function may not pass 20. Old giants stay as they are until someone shrinks them; growing one fails.
# A function is known by its directory and name (receiver included), so a move to another file of the same package
# keeps its history; a move to another package counts as new. Names that repeat in one directory (several init, twin
# build-tagged files) are compared by their highest score. gocognit leaves out functions that score 0, so one that
# grows from 0 counts as new. Tests and generated code are left out.
# Usage: sh dev/ratchet.sh [base ref, default origin/main]
set -eu
base=$(git merge-base "${1:-origin/main}" HEAD)
tmp=$(mktemp -d)
trap 'git worktree remove --force "$tmp/base" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
GOBIN="$tmp" go install github.com/uudashr/gocognit/cmd/gocognit@v1.3.0
git worktree add --detach -q "$tmp/base" "$base"
# scan dir out: one line per name, "dir|name score file:line", the highest score of the name in its directory.
scan() {
  (cd "$1" && "$tmp/gocognit" -f '{{.Complexity}} {{.FuncName}} {{.Pos}}' -ignore '_test.go$|/gen/' .) > "$2.raw"
  [ -s "$2.raw" ] || { echo "ratchet: gocognit found no functions in $1" >&2; exit 1; }
  awk '{ split($3, p, ":"); n = split(p[1], d, "/"); dir = "."; for (i = 1; i < n; i++) dir = (i == 1 ? d[i] : dir "/" d[i])
         k = dir "|" $2; if (!(k in s) || $1 > s[k]) { s[k] = $1; at[k] = p[1] ":" p[2] } }
       END { for (k in s) print k, s[k], at[k] }' "$2.raw" > "$2"
}
scan "$tmp/base" "$tmp/before"
scan . "$tmp/after"
awk -v limit=20 '
  FNR == NR { was[$1] = $2; next }
  ($1 in was) && $2 > was[$1] { printf "%s: %s grew from %d to %d\n", $3, $1, was[$1], $2; bad = 1 }
  !($1 in was) && $2 > limit { printf "%s: %s is new at %d, over %d\n", $3, $1, $2, limit; bad = 1 }
  END { exit bad }
' "$tmp/before" "$tmp/after"
