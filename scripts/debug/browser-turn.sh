#!/bin/sh
# One browser job at a time by day: sh scripts/debug/browser-turn.sh <command...>
# Asks a paused-able crawl to wait (SIGSTOP would freeze its browser, so the crawl checks the
# flag between pages: corpus.mjs waits while logs/browser-turn exists).
L="$(cd "$(dirname "$0")/../.." && pwd)/logs"
D="$L/browser-turn"
while ! mkdir "$D" 2>/dev/null; do sleep 2; done
echo $$ > "$D/pid"
trap 'rm -rf "$D"' EXIT INT TERM
while [ -f "$L/crawl-busy" ] && kill -0 "$(cat "$L/crawl-busy")" 2>/dev/null; do sleep 1; done
if [ -n "$NORMAL" ]; then "$@"; else taskpolicy -b nice -n 19 "$@"; fi
