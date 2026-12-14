#!/bin/sh
# Round 7: after a judge's current run ends, label every gate unit not yet labelled (gate3:
# the seen split, the units outside the earlier diversity sample), under the three-class prompt.
#   scripts/cloud-judge4.sh <codex|grok> <batch size> <pid of the judge's current run>
J=$1; B=$2; P=$3
while kill -0 "$P" 2>/dev/null; do sleep 30; done
node --experimental-strip-types training/calib/batch.mjs "$J" corpus-results/cloud/gate3-items.jsonl "corpus-results/cloud/gate3-$J.jsonl" --batch "$B"
[ $? -eq 3 ] && { echo "$J stopped on gate3"; exit 3; }
echo "$J gate3 finished"
