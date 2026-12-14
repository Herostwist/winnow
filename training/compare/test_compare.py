import datetime
import json
import unittest

from common import DATA, read_rows
from evaluate import compare, threshold
from night import window


class Test(unittest.TestCase):
    def test_split(self):
        rows = read_rows()
        only_train = [
            json.loads(l)["text"]
            for l in (DATA / "train.jsonl").read_text().splitlines()
        ]
        self.assertEqual(only_train, [r["text"] for r in rows if r["group"] == "train"])
        self.assertTrue(
            all(
                r["group"] != "train"
                or not r["source"].split("|")[0].endswith("frames-tune")
                for r in rows
            )
        )

    def test_extra_window(self):
        end = datetime.datetime(2026, 12, 14, 8)
        self.assertTrue(window(datetime.datetime(2026, 12, 13, 13), end))
        self.assertFalse(window(datetime.datetime(2026, 12, 13, 2), end))
        self.assertFalse(window(end, end))

    def test_clock(self):
        for h, m, ok in [
            (22, 59, False),
            (23, 0, True),
            (1, 58, False),
            (2, 45, False),
            (2, 46, True),
            (7, 55, False),
        ]:
            self.assertEqual(window(datetime.time(h, m)), ok)

    def test_no_veto_override_or_threshold_leak(self):
        rows = []
        base = {}
        scores = {}
        for i, (cls, g, ask, p) in enumerate(
            [
                ("part", "cal", True, 0.97),
                ("advert", "test", True, 0.97),
                ("part", "test", True, 0.98),
                ("advert", "test", False, 0.999),
                ("advert", "test", True, 0.99),
            ]
        ):
            rows.append(
                {
                    "id": i,
                    "cls": cls,
                    "site": "site" + str(i),
                    "kind": "card",
                    "lang": "en",
                    "group": g,
                    "eligible": ask,
                }
            )
            scores[i] = [1 - p, 0.0, 0.0, p]
            base[i] = {"ask": ask, "hide": False}
        result = compare(rows, base, scores)
        self.assertEqual(result["at"], 0.97)
        self.assertEqual(result["added"]["hidden"], {"part": 1, "advert": 1})
        self.assertEqual(result["added"]["wrong"], 1)
        self.assertEqual(threshold(rows, scores, lambda r: False), 1)


if __name__ == "__main__":
    unittest.main()
