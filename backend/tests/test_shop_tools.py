"""Stock, Clover, in-person sales, automations and texting rules, against a throwaway local database
and a pretend Clover. Needs MongoDB on localhost. Run from backend/: python -m unittest tests.test_shop_tools"""
import asyncio
import json
import os
import threading
import unittest
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest import mock
from urllib.parse import parse_qs, urlparse

os.environ.setdefault("JWT_SECRET", "test-secret")
from fastapi import FastAPI  # noqa: E402
from motor.motor_asyncio import AsyncIOMotorClient  # noqa: E402
from starlette.testclient import TestClient  # noqa: E402, F401

import automations  # noqa: E402
import clover  # noqa: E402
import inperson  # noqa: E402
import notify  # noqa: E402
import sms  # noqa: E402
import stock  # noqa: E402
import studio  # noqa: E402

UTC = timezone.utc
DB = f"morro_unittest_{os.getpid()}"  # its own database, so test runs can go side by side
now = lambda: datetime.now(UTC)  # noqa: E731
ms = lambda d: int(d.timestamp() * 1000)  # noqa: E731


class FakeClover(BaseHTTPRequestHandler):
    orders, items, status, writes = [], {}, 200, []

    def log_message(self, *a):
        pass

    def reply(self, body, code=200):
        raw = json.dumps(body).encode()
        self.send_response(code)
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        f, u = FakeClover, urlparse(self.path)
        if f.status != 200:
            return self.reply({"message": "no"}, f.status)
        if u.path.endswith("/orders"):
            q = parse_qs(u.query)
            flt = q.get("filter", ["modifiedTime>=0"])[0]
            since, off, lim = int(flt.split(">=")[1]), int(q.get("offset", ["0"])[0]), int(q["limit"][0])
            got = [o for o in f.orders if o["modifiedTime"] >= since]
            return self.reply({"elements": got[off:off + lim]})
        if u.path.endswith("/items"):
            return self.reply({"elements": [{"id": k, **v} for k, v in f.items.items()]})
        return self.reply({"id": "M", "name": "MORRO"})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        f = FakeClover
        if "/item_stocks/" in self.path:
            f.writes.append((self.path.rsplit("/", 1)[1], body["quantity"]))
            f.items[self.path.rsplit("/", 1)[1]]["itemStock"] = {"quantity": body["quantity"]}
            return self.reply({})
        new = f"NEW{len(f.items)}"
        f.items[new] = {"name": body["name"], "price": body["price"]}
        return self.reply({"id": new, **body})


def order(oid, lines, state="PAID", at=None, **kw):
    at = at or now()
    return {"id": oid, "createdTime": ms(at), "modifiedTime": ms(now()), "paymentState": state, "total": 7500,
            "lineItems": {"elements": [{"id": f"{oid}L{n}", "name": "x", "price": 7500, **li} for n, li in enumerate(lines)]}, **kw}


class ShopTools(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = AsyncIOMotorClient("mongodb://localhost:27017", serverSelectionTimeoutMS=3000)
        self.db = self.client[DB]
        await self.client.drop_database(DB)
        await self.db.pos_sales.create_index("key", unique=True)
        await self.db.campaigns.create_index("auto_key", unique=True, sparse=True)
        self.pid = (await self.db.products.insert_one({
            "slug": "hoodie", "name": "MORRO Archive Hoodie", "price": 75.0, "sizes": ["S", "M", "L"],
            "stock": {"S": 5, "M": 7, "L": 8}, "images": ["/a.jpg"], "sold_out": False, "hidden": False})).inserted_id
        self.settings = {"key": "site"}
        await self.db.settings.insert_one(dict(self.settings))
        FakeClover.orders, FakeClover.items, FakeClover.status, FakeClover.writes = [], {
            "IS": {"name": "Archive Hoodie Small", "price": 7500, "itemStock": {"quantity": 5}},
            "IM": {"name": "Archive Hoodie - M", "price": 7500, "itemStock": {"quantity": 0}}}, 200, []
        self.http = HTTPServer(("127.0.0.1", 0), FakeClover)
        threading.Thread(target=self.http.serve_forever, args=(.02,), daemon=True).start()
        os.environ["CLOVER_API_BASE"] = f"http://127.0.0.1:{self.http.server_port}"
        self.mail, self.texts = [], []

        async def send_email(to, subject, body, **kw):
            self.mail.append((to, subject))
            return True

        async def send_campaign(c, products, recips):
            self.mail += [(r["email"], c["subject"]) for r in recips]
            return {"sent": len(recips), "failed": 0, "refused": []}

        async def text(to, body):
            self.texts.append((to, body))
            return True

        async def settings():
            return await self.db.settings.find_one({"key": "site"})

        self.get_settings = settings
        self.patches = [mock.patch.object(notify, "send_email", send_email), mock.patch.object(notify, "send_campaign", send_campaign),
                        mock.patch.object(sms, "send", text), mock.patch.dict(os.environ, {"OWNER_EMAIL": "owner@x.co"})]
        for p in self.patches:
            p.start()
        admin = lambda: {"email": "owner@x.co"}  # noqa: E731
        self.studio = studio.build_router(self.db, admin, settings)
        self.auto = automations.build_router(self.db, admin, settings, self.studio.deliver)
        self.app = FastAPI()
        for r in (self.studio, self.auto, inperson.build_router(self.db, admin, settings)):
            self.app.include_router(r)
        import httpx
        self.http_client = httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://t")

    async def asyncTearDown(self):
        for p in self.patches:
            p.stop()
        sms.use()
        self.http.shutdown()
        self.http.server_close()
        await self.http_client.aclose()
        await self.client.drop_database(DB)
        self.client.close()

    async def left(self):
        return (await self.db.products.find_one({"_id": self.pid}))["stock"]

    async def person(self, email, **kw):
        await self.db.subscribers.insert_one({"email": email, "token": email, "email_status": "subscribed", "tags": [], **kw})

    async def set(self, **kw):
        await self.db.products.update_one({"_id": self.pid}, {"$set": kw})

    async def modes(self, **kw):
        await self.db.settings.update_one({"key": "site"}, {"$set": {"automations": kw}})

    # ----- Stock -----

    async def test_stock_sells_out_and_comes_back(self):
        await stock.take(self.db, self.pid, "S", 9)
        self.assertEqual((await self.left())["S"], 0)
        await stock.take(self.db, self.pid, "M", 7)
        self.assertFalse((await self.db.products.find_one())["sold_out"])
        await stock.take(self.db, self.pid, "L", 8)
        self.assertTrue((await self.db.products.find_one())["sold_out"])
        await stock.give_back(self.db, self.pid, "L", 1)
        self.assertFalse((await self.db.products.find_one())["sold_out"])
        await self.set(sold_out=True)  # the owner's own choice stays
        await stock.give_back(self.db, self.pid, "L", 1)
        self.assertTrue((await self.db.products.find_one())["sold_out"])

    # ----- In person -----

    async def test_in_person(self):
        c, url = self.http_client, "/api/admin/in-person"
        tap = {"product_id": str(self.pid), "size": "S", "method": "cash", "tap": "tap-00001"}
        rs = await asyncio.gather(*[c.post(url, json=tap) for _ in range(5)])  # five taps of the same button
        self.assertEqual({r.status_code for r in rs}, {200})
        self.assertEqual((await self.left())["S"], 4)
        rs = await asyncio.gather(*[c.post(url, json={**tap, "tap": f"tap-1000{n}"}) for n in range(7)])
        self.assertEqual(sorted(r.status_code for r in rs), [200] * 4 + [400] * 3)  # only 4 were left
        self.assertEqual((await self.left())["S"], 0)
        d = (await c.get(url)).json()
        self.assertEqual((d["today"]["items"], d["today"]["sales"]), (5, 375.0))
        self.assertEqual((await c.post(f"{url}/{d['sales'][0]['id']}/undo")).status_code, 200)
        self.assertEqual((await c.post(f"{url}/{d['sales'][0]['id']}/undo")).status_code, 400)
        self.assertEqual((await self.left())["S"], 1)
        await self.db.connections.insert_one({"_id": "clover"})
        self.assertEqual((await c.post(url, json={**tap, "method": "clover", "tap": "tap-20000"})).status_code, 400)

    # ----- Clover -----

    async def link(self):
        await clover.connect(self.db, "MERCHANT1", "token-1234567890")
        await clover.save_links(self.db, {"IS": {"product_id": str(self.pid), "size": "S"}, "IM": {"product_id": str(self.pid), "size": "M"}})

    async def test_clover_counts_each_sale_once(self):
        await self.link()
        raw = await self.db.connections.find_one({"_id": "clover"})
        self.assertNotIn("token-1234567890", json.dumps(raw))
        FakeClover.orders = [
            order("A", [{"item": {"id": "IS"}}, {"item": {"id": "IS"}}, {"item": {"id": "IM"}}]),
            order("OLD", [{"item": {"id": "IS"}}], at=now() - timedelta(days=1)),
            order("OPEN", [{"item": {"id": "IS"}}], state="OPEN"),
            order("TEST", [{"item": {"id": "IS"}}], testMode=True)]
        for _ in range(3):
            self.assertEqual(await clover.sync(self.db), {"ok": True, "error": ""})
        self.assertEqual(await self.left(), {"S": 3, "M": 6, "L": 8})
        self.assertEqual({k: v["itemStock"]["quantity"] for k, v in FakeClover.items.items()}, {"IS": 3, "IM": 6})
        self.assertEqual(sorted(FakeClover.writes), [("IM", 6), ("IS", 3)])  # and nothing rewritten needlessly
        await stock.take(self.db, self.pid, "M", 2)  # a website order
        await clover.sync(self.db)
        self.assertEqual(FakeClover.items["IM"]["itemStock"]["quantity"], 4)
        FakeClover.orders[0]["lineItems"]["elements"][0]["refunded"] = True
        FakeClover.orders[2].update(paymentState="PAID", modifiedTime=ms(now()))
        for _ in range(2):
            await clover.sync(self.db)
        self.assertEqual(await self.left(), {"S": 3, "M": 4, "L": 8})  # one back, one newly paid

    async def test_clover_typed_amount_waits_for_a_size(self):
        await self.link()
        FakeClover.orders = [order("B", []), order("C", [{"item": {"id": "ODD"}}])]
        await clover.sync(self.db)
        c, url = self.http_client, "/api/admin/in-person"
        waiting = (await c.get(url)).json()["waiting"]
        self.assertEqual(len(waiting), 2)
        self.assertEqual((await self.left())["L"], 8)
        for w in waiting:
            await c.post(f"{url}/{w['id']}/assign", json={"product_id": str(self.pid), "size": "L"})
            await c.post(f"{url}/{w['id']}/assign", json={"product_id": str(self.pid), "size": "L"})
        self.assertEqual((await self.left())["L"], 6)
        self.assertEqual((await self.db.connections.find_one())["map"]["ODD"]["size"], "L")  # remembered

    async def test_clover_many_orders_and_errors(self):
        await self.link()
        await self.set(stock={"S": 500, "M": 7, "L": 8})
        FakeClover.orders = [order(f"P{n}", [{"item": {"id": "IS"}}]) for n in range(230)]
        await clover.sync(self.db)
        self.assertEqual((await self.left())["S"], 270)
        for code, words in ((401, "didn't accept"), (403, "Essentials"), (500, "had a problem")):
            FakeClover.status = code
            res = await clover.sync(self.db)
            self.assertFalse(res["ok"])
            self.assertIn(words, res["error"])
        FakeClover.status = 200
        self.assertTrue((await clover.sync(self.db))["ok"])
        self.assertEqual((await self.left())["S"], 270)

    async def test_clover_match_and_add(self):
        products = await self.db.products.find({}).to_list(9)
        for name, size in (("Archive Hoodie Small", "S"), ("Archive Hoodie - M", "M"), ("morro archive hoodie LARGE", "L"),
                           ("Socks M", None), ("Archive Hoodie", None)):
            self.assertEqual((clover.guess(name, products) or {}).get("size"), size, name)
        await self.link()
        self.assertEqual(await clover.add_product(self.db, str(self.pid), None), 1)  # S and M are already there
        self.assertEqual(await clover.add_product(self.db, str(self.pid), None), 0)

    # ----- Automations -----

    async def test_first_look_sends_nothing(self):
        await self.person("a@x.co", tags=["restock:hoodie:S"])
        await self.set(stock={"S": 0, "M": 1, "L": 1})
        for _ in range(3):
            await self.auto.engine.tick()
        self.assertEqual((self.mail, await self.db.campaigns.count_documents({})), ([], 0))

    async def test_restock_tells_only_the_right_people_once(self):
        await self.person("s@x.co", tags=["restock:hoodie:S"])
        await self.person("m@x.co", tags=["restock:hoodie:M"])
        await self.person("any@x.co", tags=["restock:hoodie"])
        await self.person("none@x.co")
        await self.person("gone@x.co", tags=["restock:hoodie:S"], email_status="unsubscribed")
        await self.set(stock={"S": 0, "M": 7, "L": 8})
        await self.auto.engine.tick()
        await self.set(stock={"S": 9, "M": 7, "L": 8})
        await self.auto.engine.tick()
        self.assertEqual(self.mail, [])  # waits five minutes in case the owner is still typing
        with mock.patch.object(automations, "SETTLE", timedelta(0)):
            for _ in range(3):
                await self.auto.engine.tick()
        self.assertEqual(sorted(m[0] for m in self.mail), ["any@x.co", "s@x.co"])
        self.assertEqual((await self.db.subscribers.find_one({"email": "m@x.co"}))["tags"], ["restock:hoodie:M"])
        self.assertEqual((await self.db.subscribers.find_one({"email": "s@x.co"}))["tags"], [])

    async def test_almost_gone_asks_first(self):
        await self.person("a@x.co")
        await self.person("buyer@x.co", is_customer=True)
        await self.auto.engine.tick()
        await self.set(stock={"S": 3, "M": 0, "L": 1})
        for _ in range(3):
            await self.auto.engine.tick()
        self.assertEqual({m[0] for m in self.mail}, {"owner@x.co"})  # low stock note and "ready to send"
        self.assertEqual(len(self.mail), 2)
        c, url = self.http_client, "/api/admin/automations"
        wait = (await c.get(url)).json()["waiting"]
        self.assertEqual(len(wait), 1)
        rs = await asyncio.gather(*[c.post(f"{url}/{wait[0]['id']}/approve") for _ in range(3)])
        self.assertEqual(sorted(r.status_code for r in rs), [200, 400, 400])
        await asyncio.sleep(.2)
        self.assertEqual([m[0] for m in self.mail[2:]], ["a@x.co"])

    async def test_off_means_off(self):
        await self.person("a@x.co")
        await self.modes(almost_gone="off", low_stock="off", restock="off")
        await self.auto.engine.tick()
        await self.set(stock={"S": 1, "M": 0, "L": 0})
        await self.auto.engine.tick()
        self.assertEqual((self.mail, await self.db.campaigns.count_documents({})), ([], 0))

    async def test_sale_and_drop(self):
        await self.person("a@x.co")
        await self.modes(sale="auto", drop="auto", low_stock="off")
        sale = {"id": "1", "name": "3 DAY SALE", "enabled": True, "prices": {str(self.pid): 65.0},
                "starts_at": (now() - timedelta(hours=1)).isoformat(), "ends_at": (now() + timedelta(hours=60)).isoformat()}
        await self.db.settings.update_one({"key": "site"}, {"$set": {"sale": sale, "drop_mode": True, "drop_label": "DROP 02",
                                                                     "drop_at": (now() - timedelta(minutes=2)).isoformat()}})
        for _ in range(3):
            await self.auto.engine.tick()
        self.assertEqual(sorted(m[1] for m in self.mail), ["3 DAY SALE: MORRO Archive Hoodie is $65", "DROP 02 is live"])
        sale.update(starts_at=(now() - timedelta(hours=60)).isoformat(), ends_at=(now() + timedelta(hours=5)).isoformat())
        await self.db.settings.update_one({"key": "site"}, {"$set": {"sale": sale}})
        for _ in range(3):
            await self.auto.engine.tick()
        self.assertEqual(self.mail[2:], [("a@x.co", "Last hours: MORRO Archive Hoodie at $65")])

    async def test_checkout_reminder(self):
        await self.http_client.put("/api/admin/automations", json={"modes": {"checkout": "auto"}})
        await self.db.settings.update_one({"key": "site"}, {"$set": {"checkout_since": (now() - timedelta(hours=9)).isoformat()}})

        async def cart(email, hours, size="S", **kw):
            await self.db.orders.insert_one({"payment_status": "pending", "contact_email": email, "created_at": (now() - timedelta(hours=hours)).isoformat(),
                                             "items": [{"product_id": str(self.pid), "name": "Hoodie", "size": size, "qty": 1}], **kw})
        for who in ("yes", "recent", "bought", "before", "left"):
            await self.person(f"{who}@x.co", **({"email_status": "unsubscribed"} if who == "left" else {}))
        await cart("yes@x.co", 3)
        await cart("yes@x.co", 2)  # two carts, one reminder
        await cart("recent@x.co", .5)
        await cart("bought@x.co", 3)
        await self.db.orders.insert_one({"payment_status": "paid", "customer_email": "Bought@x.co", "paid_at": now().isoformat()})
        await cart("before@x.co", 12)  # from before it was switched on
        await cart("left@x.co", 3)
        await cart("stranger@x.co", 3)
        for _ in range(3):
            await self.auto.engine.tick()
        self.assertEqual([m[0] for m in self.mail], ["yes@x.co"])

    # ----- Texts -----

    async def test_text_hours(self):
        def ny(h, m=0, month=1):
            return datetime(2027, month, 15, h, m, tzinfo=sms.TZ)
        for t, ok in ((ny(10, 59), False), (ny(11), True), (ny(20, 44), True), (ny(20, 45), False), (ny(3, month=7), False), (ny(12, month=7), True)):
            self.assertEqual(sms.in_hours(t), ok, t)
        self.assertEqual(sms.next_open(ny(9)), ny(11))
        self.assertEqual(sms.next_open(ny(22)), datetime(2027, 1, 16, 11, tzinfo=sms.TZ))

    async def campaign(self):
        return (await self.db.campaigns.insert_one({"subject": "Hi", "headline": "Hi", "segment": "all", "send_email": True,
                                                    "sms_enabled": True, "sms_text": "Hi", "status": "sending"})).inserted_id

    async def test_texts_wait_for_daytime_and_share_a_phone(self):
        sms.use("AC", "t", "+18885550100", True)
        for n in range(3):
            await self.person(f"p{n}@x.co", phone="+12155550100", sms_status="subscribed")
        await self.person("pending@x.co", phone="+12155550101", sms_status="pending")
        with mock.patch.object(sms, "in_hours", lambda *a: False):
            await self.studio.deliver(await self.campaign())
        self.assertEqual((len(self.mail), self.texts), (4, []))
        later = await self.db.campaigns.find_one({"status": "scheduled"})
        self.assertFalse(later["send_email"])
        with mock.patch.object(sms, "in_hours", lambda *a: True):
            await self.studio.deliver(later["_id"])
        self.assertEqual((len(self.mail), [t[0] for t in self.texts]), (4, ["+12155550100"]))

    async def test_stop_covers_every_record_with_that_phone(self):
        for n in range(3):
            await self.person(f"p{n}@x.co", phone="+12155550100", sms_status="pending")
        with mock.patch.object(sms, "valid_signature", lambda *a: True):
            for word, status in (("Y", "subscribed"), ("STOP", "unsubscribed"), ("START", "subscribed")):
                r = await self.http_client.post("/api/sms/inbound", data={"From": "+12155550100", "Body": word})
                self.assertEqual(r.status_code, 200)
                self.assertEqual(await self.db.subscribers.distinct("sms_status"), [status])

    async def test_unapproved_number_sends_nothing(self):
        sms.use("AC", "t", "+18885550100", False)
        self.assertFalse(sms.enabled())


if __name__ == "__main__":
    unittest.main()
