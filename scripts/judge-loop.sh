#!/bin/sh
# Judge a growing crawl until the crawl writing it has exited.
# usage: scripts/judge-loop.sh <corpus dir> <judge args...>
DIR=$1; shift
NAME=$(basename "$DIR")
while pgrep -f "corpus.mjs.*--out $NAME( |$)" >/dev/null; do
  node training/label/judge.mjs "$DIR" "$@"
  sleep 120
done
node training/label/judge.mjs "$DIR" "$@"
