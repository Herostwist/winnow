#!/bin/bash
# stopjob.sh <name>: stop one supervised job and its own child processes, by exact process id.
cd "$(dirname "$0")/../.."; p=$(cat "logs/sup-$1.pid")
tree(){ for c in $(pgrep -P "$1"); do echo "$c"; tree "$c"; done; }
all="$p $(tree "$p" | tr '\n' ' ')"
for x in $all; do kill "$x" 2>/dev/null; done; sleep 3
for x in $all; do kill -0 "$x" 2>/dev/null && kill -9 "$x"; done
echo "$1 stopped ($(wc -w <<<"$all" | tr -d ' ') processes)"
