# Real units spliced into older fixtures (round 7)

Every unit below was frozen with `scripts/fixtures/freeze.mjs --fragment` from a page saved in
`audit-results/snap/` (gitignored; development only). Brands, people and hosts are renamed with
the maps in `scripts/fixtures/prep/`. Winnow's own debug marks are stripped before freezing.
The full-page real7 fixtures are rebuilt by `scripts/fixtures/rebuild-real7.sh`.

| Fixture / unit | Source page | Root selector | Width | Map / prep | After freezing |
|---|---|---|---|---|---|
| `regress5/rails.html` `#partners` | `bkp-article.html` | `#taboola-right-rail-thumbnails` | 1360 | `rail-brands.json` | — |
| `regress5/rails.html` `#web-list` | `bkp-article.html` | `#taboola-below-article-widget-pl1` | 1360 | `rail-brands.json` | wrapped in `<div id="web-list">` |
| `news.html` `native-widget` | `bkp-article.html` | `#taboola-below-article-widget-pl1` | 1024 | `rail-brands.json` | `gt` attributes on the root |
| `regress4/units.html` `#serp-ad` | Bing search snapshot | `li[data-bm="154"]` | 1360 | `bing-brands.json` | `id="serp-ad"` on the root |
| `regress4/units.html` `#teaser` | `independent-static.html` | `[data-position="4"][data-name="HeroPlus6Articles"]` | 1360 | `news-brands.json`, prep `news-row.js` | article links rewritten to `/<section>/story-N.html`; ids on three articles |
| sponsored tile (`feed.html`, `spa.html`, `video.html`, `thirdparty3/pages/spa.html`) | `bkp-article.html` | `#taboola-below-article-thumbnails` | 700 (video: 420; recycler: 1360) | `rail-brands.json`, prep `feed-tiles.js` | card `spon4` cut to its first tile |
| organic card (`thirdparty3/pages/longfeed.html`, `fixtures/perf/cards.json`) | `bkp-article.html` | `.trc_rbox.organic-thumbs-feed-01-x-delta` | 1360 | `rail-brands.json` | site links made relative; inline styles folded into classes |

Checks after every freeze: no real brand or host names (`grep` the output for the names in the
map and for real domains), no `data-winnow` attributes, and the unit's text reads as expected.
