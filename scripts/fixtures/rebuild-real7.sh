#!/bin/sh
# Rebuild the round-7 fixtures from the saved real pages (development only; the saved pages are
# in audit-results/snap/, which is gitignored). Headless; fetches the saved pages' stylesheets.
set -e
cd "$(dirname "$0")/../.."
F="node scripts/fixtures/freeze.mjs"
P=scripts/fixtures/prep
S=audit-results/snap
$F $S/amz-uk-running.html "https://www.amazon.co.uk/s?k=running+shoes" ".s-main-slot" fixtures/real7/shop-results.html --host www.riverline-market.test --prep $P/amazon-results.js --map $P/amazon-brands.json --title "Riverline: running shoes" | head -1
$F $S/amz-jp-coffee.html "https://www.amazon.co.jp/s?k=x" ".s-main-slot" fixtures/real7/shop-results-ja.html --host www.kawabe-ichiba.test --prep $P/amazon-results.js --map $P/amazon-ja-brands.json --title "川辺市場 : コーヒーメーカー" --lang ja | head -1
$F $S/https___www_bing_com_search_q_wireless_headphones.html "https://www.bing.com/search?q=wireless+headphones" "#b_results" fixtures/real7/search-results.html --host www.seekwell.test --prep $P/bing-results.js --map $P/bing-brands.json --title "wireless headphones - Seekwell" | head -1
$F $S/https___www_bing_com_shop_q_headphones.html "https://www.bing.com/shop?q=headphones" "#resultsContainer" fixtures/real7/shopping-tab.html --host www.seekwell.test --prep $P/bing-shop.js --map $P/bing-shop-brands.json --title "headphones - Seekwell Shopping" | head -1
