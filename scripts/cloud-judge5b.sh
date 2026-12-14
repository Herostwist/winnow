#!/bin/sh
# Round 7: label the r7o frame re-crawls with one judge while they are still crawling (frame4),
# topping the item list up every pass, until both crawls have ended and every item is labelled.
#   scripts/cloud-judge5.sh <codex|grok> <batch size>
J=$1; B=$2
while :; do
  crawling=0; pgrep -qf "r7o-frames-t" && crawling=1
  node --experimental-strip-types training/label/cloud_items.mjs --what frames --split seen,tune r7o-frames-train r7o-frames-tune > corpus-results/cloud/frame4-items.jsonl.new-$J 2>/dev/null && mv corpus-results/cloud/frame4-items.jsonl.new-$J corpus-results/cloud/frame4-items.jsonl
  node --experimental-strip-types training/calib/batch.mjs "$J" corpus-results/cloud/frame4-items.jsonl "corpus-results/cloud/frame4-$J.jsonl" --batch "$B"
  [ $? -eq 3 ] && { echo "$J stopped on frame4"; exit 3; }
  [ $crawling -eq 0 ] && break
  sleep 300
done
echo "$J frame4 finished"
