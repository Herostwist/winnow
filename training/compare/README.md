# Local classifier experiment, 12 December 2026

The comparison uses recorded region descriptors. The unit is one candidate box, including boxes that were never hidden. Discovery, live layout changes and timing are outside this replay. The independent label-first trial in `training/label_first` measures which boxes are proposed.

## Data and limits

- `prepare.mjs` uses the r11c serializer, domain key, feature extractor and guards on older descriptors. Some newer guard facts are missing from old captures. It uses judge agreement from eight development crawls, plus negative examples from two ad-free training crawls after exemptions. It skips empty slots, unresolved labels, conflicting duplicates, redirects to other sites and evaluation-only sites. Gate URL lists only supply exclusions. No new page content goes to a judge.
- Four proxy labels in logit order are other site content, house promotion, mixed box and paid advert. “Other” is broader than editorial. Some paid-vs-empty and house cases rely on the screenshot judge. A mixed box means a paid item together with content that should stay. These are noisy historical labels.
- Whole sites stay together. The trial subdivides the historical tuning pool and ad-free training sites by deterministic domain hash. Exact duplicate input strings cannot cross folds. The test fold is unseen by these new fits. The frozen baseline may have seen some of the domains, and earlier development used the wider tuning pool. This is not the project's sealed evaluation.
- The frozen r11c replay is a reference. A new four-class LightGBM uses the same 6,324 training examples as the two neural models. All three use inverse square root class weighting. The transformers use mean pooling, 128 tokens, three epochs and seed 7. DistilBERT uses six layers, multilingual E5 uses four and its vocabulary is pruned on training texts only. No model trains on the 2,605 calibration or 2,784 evaluation examples.
- Compare independent predictions after common safety checks and additions on uncertain baseline items only. The second stage may never override a veto, explicit keep or protection. Each threshold must strictly exceed both 0.95 and the highest corresponding non-ad score on calibration sites. With no eligible negatives, abstain. Always report missed paid ads, extra ads, wrong hides (other and mixed), and house promotions separately. Any added wrong hide disqualifies a candidate. Even zero observed errors does not certify safety.
- Report incremental recall with a 95% paired domain bootstrap and the count of sites contributing additional ads. Compare both ONNX quantizations, native CPU time, browser startup, single-item timings and parity on the same 30 inputs. Browser results use a headless isolated page with local responses served through Playwright. Timings include tokenization, and startup includes interception overhead. They do not measure full-extension page latency. Check for browser score drift before treating Python cutoffs as usable.
- Keep the installed release unchanged. No automatic promotion or threshold changes. A promising result would require safety gates on a new frozen build.

## Reproduction

Run from the repository root with the existing locked Python environments under `training/reader/env` and `training/train`, plus Node and the existing Playwright installation. The fetch step downloads and checks a pinned public checkpoint. E5 is already cached under `.cache/hf/multilingual-e5-small`. The rest runs offline.

```sh
training/reader/env/.venv/bin/python training/compare/fetch.py
node training/compare/prepare.mjs
training/reader/env/.venv/bin/python training/compare/test_compare.py
training/reader/env/.venv/bin/python training/compare/night.py --check
PYTHONDONTWRITEBYTECODE=1 python3 scripts/debug/supervise.py compare12 0 training/reader/env/.venv/bin/python training/compare/night.py
```

The queue is already launched. Do not launch it twice. Normally it waits for 23:00 and ends by 07:54. An optional machine-local ISO timestamp in `logs/compare/full-speed-until` opens the window immediately and sets a deadline five minutes before the specified time. Expired overrides are ignored. Both modes pause for high load and the 01:58–02:46 quiet period. It runs one step at a time. See `logs/sup-compare12.log`, `logs/compare/*.done`, `training/data/compare/stats.json` and `training/data/compare/results.json`. Model files are under `.cache/compare`. Resume after a failure with the same supervisor command once the previous process has exited. Finished steps are skipped, and the report regenerates. Use fresh output, marker and cache directories for any change of data or training protocol.
