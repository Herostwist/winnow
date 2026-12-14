#!/bin/sh
# Round 7: label the embed crawl's train half (r7-embeds-train; the test half is never sent) with
# one judge while it is still crawling, topping the item list up every pass, until the crawl has
# ended and every item is labelled.
#   scripts/cloud-judge6.sh <codex|grok> <batch size>
J=$1; B=$2
while :; do
  crawling=0; pgrep -qf "out r7-embeds-train" && crawling=1
  node --experimental-strip-types training/label/cloud_items.mjs --what frames --split seen r7-embeds-train > corpus-results/cloud/embed-items.jsonl.new-$J 2>/dev/null && mv corpus-results/cloud/embed-items.jsonl.new-$J corpus-results/cloud/embed-items-$J.jsonl
  node --experimental-strip-types training/calib/batch.mjs "$J" corpus-results/cloud/embed-items-$J.jsonl "corpus-results/cloud/embed-$J.jsonl" --batch "$B"
  [ $? -eq 3 ] && { echo "$J stopped on embed"; exit 3; }
  [ $crawling -eq 0 ] && break
  sleep 300
done
cp corpus-results/cloud/embed-items-$J.jsonl corpus-results/cloud/embed-items.jsonl
echo "$J embed finished"
