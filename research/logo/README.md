# Winnow logo

The mark is a cream disc split along a steep diagonal. The kept piece is cream, and the smaller gold piece (the chaff, or the ad) slides away up and to the right, on a deep-green tile. In the "off" state the two pieces close back into one grey disc with a thin seam.

It was picked from 20 concepts and refined over four rounds of independent scoring by Claude Fable 5.2 and GPT-6.2 Astra (final scores 8.6 and 8.7 out of 10).

- `generate.mjs` builds the four SVGs from the settings in `ship.json`: `node research/logo/generate.mjs ship` writes them to `research/logo/ship/`.
- `verify.mjs` renders them and measures the margins, peak heights and area ratio from the pixels: `node research/logo/verify.mjs research/logo/ship`.
- Copy the results into `assets/` (`fe1.svg` → `icon.svg`, `fe1-16.svg` → `icon-16.svg`, `fe1-off.svg` → `icon-off.svg`, `fe1-off-16.svg` → `icon-off-16.svg`) and run `npm run icons`.

Open issues from the last round of review:
- At 16 px, one judge wanted the gold piece lifted further and the other wanted it closer.
- The off state could use a desaturated green tile instead of neutral grey.
- The tile edge has low contrast on dark toolbars.
