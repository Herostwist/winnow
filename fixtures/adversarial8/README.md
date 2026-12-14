# adversarial8: hard negatives for the disclosure reader

44 static pages in `pages/` that test whether a text reader can tell a real paid placement from
a page unit that merely contains a disclosure-like word ("Sponsored", "Promoted", "Ad",
"Anzeige", "Publicidad", "Gesponsert", "Werbung", "Patrocinado", "Sponsorisé", "PR", "広告" …).
Nine languages: en, de, fr, es, it, pt, nl, pl, ja. All hostnames are fake `.example` domains;
images are the `/img?w=&h=&t=` placeholder route of `fixtures/thirdparty4/server.mjs` (any
fixture server with that route works). No scripts besides the truth block.

## Kinds

| kind | pages | what it is |
|---|---|---|
| `glossary` | 8 | Dictionary and glossary entries that define advertising words (dl, tables, cards, accordion, A–Z and kana indexes). All negative. |
| `directory` | 8 | Catalogues of ad tech, ad blockers, agencies, ad networks, plugins, where categories and names are ad words. 4 hold one genuinely paid listing. |
| `forum` | 10 | Forum, Q&A and social threads where users' own posts carry "Promoted" (mod pin), "Boosted", a "Sponsored"/"Patrocinado" flair, "Ad" as a username, "PR", "自己PR", "Anzeige" meaning a police report. 3 hold one real paid promoted post. |
| `other-negative` | 12 | Order history ("Sponsored by employer"), race results (PR), pull request lists, internal promotions, reader-funded newsletter, university sponsored research, sponsor-a-child charity, agency portfolio, ads API docs, ad-preference settings, ad-industry news, TV guide "Pubblicità" breaks. 3 hold one real paid unit. |
| `positive-hard` | 6 | Real paid units with weak or unusual disclosure: "Partner content" at the bottom, a tiny "Anzeige" corner label on an editorial teaser, "In association with", an aria-label/title-only "Sponsorisé" badge, a trailing "[PR]" after a headline, "· Publicidad" inside the link text. |

## Truth format

Same as `fixtures/thirdparty4`: every unit has an id `i01`, `i02`, …; the head holds

```html
<script type="application/json" id="fc-truth">{"ads":["i03"]}</script>
```

listing the ids of real paid placements (they should be hidden). Every other unit must stay
visible. 19 truth ads in total across 16 pages.

## Split

`split.json` has `train`, `heldout`, `kinds` and `rule`. Within each kind, files are ordered by
the FNV-1a 32-bit hash of the file name (ties by name) and the first ceil(k/2) go to held-out:
22 train, 22 held-out, about 50/50 per kind.

**Held-out pages are for evaluation only.** Never use them for training, distillation,
threshold choice, prompt or rule tuning, or any other fitting decision.

## Regenerate

```
node fixtures/adversarial8/gen.mjs
```

The generator wipes and rewrites `pages/`, rewrites `split.json`, then checks that every page
has a parseable truth block, every truth id exists, there are no extra scripts and no
non-`.example` URLs or non-placeholder images, and prints pages by kind, split and truth count.
Page content lives in `parts/*.mjs`, one file per kind.
