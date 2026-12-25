"""Run from backend/: python -m unittest tests.test_sales"""
import unittest
from datetime import datetime, timedelta, timezone

import sales

UTC = timezone.utc
HOODIE = {"_id": "h", "slug": "hoodie", "name": "Hoodie", "price": 75.0, "images": ["a", "b"]}
TEE = {"_id": "t", "slug": "tee", "name": "Tee", "price": 40.0, "images": ["c"]}


def sale(start=-1, end=1, prices=None, **kw):
    now = datetime.now(UTC)
    return {"id": "1", "name": "3 DAY SALE", "enabled": True, "hero": True, "countdown": True,
            "starts_at": (now + timedelta(hours=start)).isoformat(), "ends_at": (now + timedelta(hours=end)).isoformat(),
            "prices": prices if prices is not None else {"h": 65.0}, **kw}


def form(**kw):
    day = datetime.now(sales.SHOP_TZ)
    base = {"name": " 3 day  sale ", "starts_local": day.strftime("%Y-%m-%dT00:00"),
            "ends_local": (day + timedelta(days=2)).strftime("%Y-%m-%dT23:59"), "prices": {"h": 65}}
    return sales.SaleUpdate(**{**base, **kw})


class Pricing(unittest.TestCase):
    def test_live_only_inside_the_window(self):
        s = {**sale(), "starts_at": "2026-12-25T05:00:00+00:00", "ends_at": "2026-12-28T04:59:59+00:00"}
        for when, price in (("2026-12-25T04:59:59", 75.0), ("2026-12-25T05:00:00", 65.0),
                            ("2026-12-28T04:59:58", 65.0), ("2026-12-28T04:59:59", 75.0)):
            now = datetime.fromisoformat(when).replace(tzinfo=UTC)
            self.assertEqual(sales.apply(HOODIE, s, now)["price"], price, when)

    def test_original_product_is_untouched(self):
        out = sales.apply(HOODIE, sale())
        self.assertEqual((out["price"], out["compare_at"], HOODIE["price"]), (65.0, 75.0, 75.0))
        self.assertNotIn("compare_at", HOODIE)

    def test_not_on_sale(self):
        self.assertNotIn("compare_at", sales.apply(TEE, sale()))
        self.assertEqual(sales.apply(HOODIE, sale(prices={"h": 80}))["price"], 75.0)
        self.assertEqual(sales.apply(HOODIE, sale(prices={"h": 0}))["price"], 75.0)
        self.assertEqual(sales.apply(HOODIE, sale(enabled=False))["price"], 75.0)
        self.assertEqual(sales.apply(HOODIE, None)["price"], 75.0)
        self.assertEqual(sales.apply(HOODIE, {})["price"], 75.0)


class Build(unittest.TestCase):
    def test_times_are_new_york_and_include_the_last_minute(self):
        s = sales.build(form(starts_local="2030-12-25T00:00", ends_local="2030-12-27T23:59"), [HOODIE])
        self.assertEqual(s["starts_at"], "2030-12-25T05:00:00+00:00")
        self.assertEqual(s["ends_at"], "2030-12-28T04:59:59+00:00")
        self.assertEqual(s["name"], "3 day sale")
        v = sales.admin_view(s)
        self.assertEqual((v["starts_local"], v["ends_local"]), ("2030-12-25T00:00", "2030-12-27T23:59"))

    def test_rejects_bad_input(self):
        for bad in ({"name": "  "}, {"starts_local": ""}, {"ends_local": "2020-01-01T00:00"}, {"prices": {}},
                    {"prices": {"h": 75}}, {"prices": {"h": 90}}, {"prices": {"h": 0.1}}, {"prices": {"h": -5}},
                    {"prices": {"h": float("nan")}}, {"prices": {"gone": 5}}, {"ends_local": "9999-12-31T23:59"},
                    {"starts_local": "2031-01-02T00:00", "ends_local": "2031-01-01T00:00"}):
            with self.assertRaises(sales.SaleError, msg=str(bad)):
                sales.build(form(**bad), [HOODIE])

    def test_editing_a_running_sale_keeps_its_id(self):
        first = sales.build(form(), [HOODIE])
        self.assertEqual(sales.build(form(prices={"h": 60}), [HOODIE], first)["id"], first["id"])
        self.assertNotEqual(sales.build(form(), [HOODIE], {**first, "enabled": False})["id"], first["id"])


class Public(unittest.TestCase):
    def test_hides_upcoming_ended_and_hidden(self):
        self.assertIsNone(sales.public_view(sale(start=1, end=2), [HOODIE]))
        self.assertIsNone(sales.public_view(sale(start=-2, end=-1), [HOODIE]))
        self.assertIsNone(sales.public_view(sale(), [{**HOODIE, "hidden": True}]))

    def test_summary(self):
        v = sales.public_view(sale(), [TEE, HOODIE])
        self.assertEqual((v["product"]["price"], v["product"]["compare_at"], v["max_percent"], v["same_price"]),
                         (65.0, 75.0, 13, True))
        v = sales.public_view(sale(prices={"h": 65, "t": 20}), [TEE, HOODIE])
        self.assertEqual((v["max_percent"], v["same_price"], v["count"], v["product"]["images"]), (50, False, 2, ["c"]))


    def test_percent_is_exact(self):
        self.assertEqual((sales.percent_off(71, 100), sales.percent_off(65, 75)), (29, 13))


class Expiry(unittest.TestCase):
    def test_stripe_limits(self):
        now = datetime.now(UTC)
        gap = lambda until: sales.checkout_expiry(until)["expires_at"] - now.timestamp()
        self.assertGreater(gap((now + timedelta(minutes=2)).isoformat()), 30 * 60)
        self.assertAlmostEqual(gap((now + timedelta(hours=5)).isoformat()), 5 * 3600, delta=2)
        self.assertEqual(sales.checkout_expiry((now + timedelta(days=2)).isoformat()), {})
        self.assertEqual(sales.checkout_expiry(None), {})


if __name__ == "__main__":
    unittest.main()
