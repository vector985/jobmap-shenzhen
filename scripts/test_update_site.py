import unittest

from update_site import assess_refresh


class PublicationTests(unittest.TestCase):
    def run_refresh(self, before, results, ids):
        employers = [{"id": key, "name": key, "catalog": key} for key in results]
        report = {"completedAt": "2026-12-10T00:15:00Z", "employers": {
            key: {"attempt": {"result": result}, "lastSuccessful": {"at": "2026-12-10T00:15:00Z"}}
            for key, result in results.items()
        }}
        blocked, alerts, summary = assess_refresh(before, report, employers,
            [{"id": key, "employer": "a"} for key in ids])
        self.assertIn("本轮共", summary)
        return blocked, alerts, report

    def test_streak_and_recovery(self):
        results = {"a": "complete", "b": "complete", "c": "partial"}
        blocked, alerts, first = self.run_refresh({}, results, "abcd")
        self.assertFalse(blocked or alerts)
        _, alerts, second = self.run_refresh(first, results, "abce")
        self.assertTrue(alerts)
        self.assertEqual(second["changes"]["missing"], ["d"])
        self.assertEqual(second["changes"]["added"], ["e"])
        results["c"] = "complete"
        _, alerts, third = self.run_refresh(second, results, "abcde")
        self.assertFalse(alerts)
        self.assertEqual(third["changes"]["restored"], ["d"])
        self.assertEqual(third["employers"]["c"]["incompleteRuns"], 0)

    def test_mass_failure_or_drop_stops_publication(self):
        ok = {"a": "complete"}
        _, _, old = self.run_refresh({}, ok, "abcdefghij")
        self.assertTrue(self.run_refresh(old, ok, "abcdef")[0])
        self.assertFalse(self.run_refresh(old, ok, "abcdefg")[0])
        self.assertTrue(self.run_refresh(old, {"a": "partial", "b": "complete"}, "abcdefghij")[0])
        self.assertTrue(self.run_refresh({}, ok, "")[0])
