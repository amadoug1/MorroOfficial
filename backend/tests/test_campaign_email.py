"""Run from backend/: python -m unittest tests.test_campaign_email"""
import asyncio
import os
import unittest
from unittest import mock

import notify

PEOPLE = [{"email": f"p{n}@gmail.com", "token": str(n)} for n in range(42)]
BAD = {"email": "someone@example.com", "token": "bad"}
CAMPAIGN = {"subject": "Hi", "headline": "Hi", "body": "Hi"}


class CampaignEmail(unittest.TestCase):
    def send(self, people, answer=None):
        got = []

        def post(batch, key):
            if answer:
                return answer
            if any(b["to"][0].endswith("example.com") for b in batch):
                return 422, "Invalid `to` field"
            got.extend(b["to"][0] for b in batch)
            return 200, ""

        with mock.patch.dict(os.environ, {"RESEND_API_KEY": "x"}), mock.patch.object(notify, "_post_batch", post), \
                mock.patch.object(notify.time, "sleep"):
            return asyncio.run(notify.send_campaign(CAMPAIGN, [], people)), got

    def test_one_bad_address_does_not_block_the_rest(self):
        for at in (0, 13, 42):
            res, got = self.send(PEOPLE[:at] + [BAD] + PEOPLE[at:])
            self.assertEqual(sorted(got), sorted(p["email"] for p in PEOPLE))  # everyone, once each
            self.assertEqual((res["sent"], res["failed"], res["refused"]), (42, 1, [BAD["email"]]))
            self.assertNotIn("error", res)

    def test_all_good(self):
        res, got = self.send(PEOPLE)
        self.assertEqual((res["sent"], res["failed"], len(got)), (42, 0, 42))

    def test_limit_and_outage_are_not_retried(self):
        for answer, words in (((429, ""), "limit"), ((0, ""), "didn't accept"), ((500, "x"), "didn't accept")):
            res, _ = self.send(PEOPLE, answer)
            self.assertEqual((res["sent"], res["failed"], res["refused"]), (0, 42, []))
            self.assertIn(words, res["error"])


if __name__ == "__main__":
    unittest.main()
