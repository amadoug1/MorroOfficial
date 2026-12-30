"""Studio → Automations: things the shop does by itself.

Each rule is off, "ask" (the message is written and waits for the owner's OK) or "auto".
Rules look at the difference between now and what was last seen (db.automation_state), so they
work no matter how stock changed, and still catch up if the server was asleep. The first look
only takes notes: switching this on never sends anything about the past.
"""
import asyncio
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Dict

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from pymongo.errors import DuplicateKeyError

import notify
import sales
import sms
import stock

logger = logging.getLogger(__name__)

RULES = {  # key: (choices, default)
    "restock": (("off", "ask", "auto"), "auto"),
    "drop": (("off", "ask", "auto"), "ask"),
    "sale": (("off", "ask", "auto"), "ask"),
    "almost_gone": (("off", "ask", "auto"), "ask"),
    "checkout": (("off", "auto"), "off"),
    "low_stock": (("off", "auto"), "auto"),
}
ALMOST_GONE = 5   # pieces left in all sizes together
LOW_SIZE = 2      # left in one size
SETTLE = timedelta(minutes=5)      # the owner may still be typing in stock
LAST_HOURS = timedelta(hours=6)

_utc = lambda: datetime.now(timezone.utc)  # noqa: E731


class Modes(BaseModel):
    modes: Dict[str, str]


def modes(settings: dict) -> dict:
    saved = settings.get("automations") or {}
    return {k: saved.get(k) if saved.get(k) in choices else default for k, (choices, default) in RULES.items()}


def _parse(v):
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _message(prod: dict = None, **kw) -> dict:
    """A campaign, the same shape Studio → Send a drop makes."""
    base = {"subject": "", "preheader": "", "eyebrow": "Inner circle", "headline": "", "body": "", "image": "",
            "button_text": "Shop now", "button_url": "/shop", "product_ids": [], "segment": "all",
            "send_email": True, "sms_enabled": True, "sms_text": ""}
    if prod:
        base.update(image=(prod.get("images") or [""])[0], product_ids=[str(prod["_id"])], button_url=f"/product/{prod['slug']}")
    return {**base, **kw}


class Engine:
    def __init__(self, db, get_settings_doc, deliver):
        self.db, self.settings, self.deliver = db, get_settings_doc, deliver

    async def _state(self, key: str) -> dict:
        return await self.db.automation_state.find_one({"_id": key}) or {}

    async def _save(self, key: str, **values):
        await self.db.automation_state.update_one({"_id": key}, {"$set": values}, upsert=True)

    async def _once(self, key: str, value: str) -> bool:
        """True the first time this value is seen under this key."""
        if (await self._state(key)).get("value") == value:
            return False
        await self._save(key, value=value)
        return True

    async def launch(self, rule: str, mode: str, key: str, message: dict, hours: float):
        """Send it, or write it up for the owner to approve. `key` makes sure it's only ever made once."""
        from studio import email_filter, sms_filter
        if mode == "off":
            return
        emails = await self.db.subscribers.count_documents(email_filter(message["segment"]))
        phones = len(await self.db.subscribers.distinct("phone", sms_filter(message["segment"]))) if sms.enabled() else 0
        if not emails and not phones:
            return
        now = _utc()
        doc = {**message, "send_email": bool(emails), "sms_enabled": bool(phones), "auto_key": f"{rule}:{key}", "rule": rule,
               "status": "proposed" if mode == "ask" else "sending", "scheduled_at": None, "created_at": now.isoformat(),
               "created_by": "automation", "expires_at": (now + timedelta(hours=hours)).isoformat(),
               "audience_size": {"emails": emails, "sms": phones}}
        try:
            res = await self.db.campaigns.insert_one(doc)
        except DuplicateKeyError:
            return
        if mode == "auto":
            await self.deliver(res.inserted_id)
        else:
            who = " and ".join(x for x in (f"{emails} email{'s' * (emails != 1)}" if emails else "",
                                           f"{phones} text{'s' * (phones != 1)}" if phones else "") if x)
            await notify.owner_note(f"Ready to send: {message['headline']}",
                                    [f"Your shop wrote a message for {who}. Nothing goes out until you approve it."],
                                    "Look it over", "/admin?tab=automations")

    # ----- Rules -----

    async def products(self, m: dict):
        alerts = []
        for p in await self.db.products.find({}).to_list(200):
            key, now = f"product:{p['_id']}", _utc()
            seen = await self._state(key)
            sizes = p.get("sizes") or []
            gone = [s for s in sizes if p.get("sold_out") or p.get("hidden") or stock.left(p, s) == 0]
            total = stock.total(p)
            low = [s for s in sizes if (n := stock.left(p, s)) is not None and n <= LOW_SIZE]
            if not seen:
                await self._save(key, out=gone, back={}, total=total, low=low)
                continue

            # Back in stock: a size that was gone is here, and has stayed for a few minutes.
            out, back = set(seen.get("out") or []), dict(seen.get("back") or {})
            ready = []
            for s in sizes:
                if s in gone:
                    out.add(s)
                    back.pop(s, None)
                elif s in out:
                    since = _parse(back.setdefault(s, now.isoformat()))
                    if now - since >= SETTLE:
                        ready.append(s)
            stamp = min((back[s] for s in ready), default="")
            for s in ready:
                out.discard(s)
                back.pop(s, None)
            out &= set(sizes)
            await self._save(key, out=sorted(out), back=back, total=total, low=low)
            if ready:
                name, listed = p["name"], ", ".join(ready)
                await self.launch("restock", m["restock"], f"{p['slug']}:{','.join(ready)}:{stamp}", _message(
                    p, segment=f"restocked:{p['slug']}:{','.join(ready)}", eyebrow="Restock", subject=f"{name} is back",
                    preheader=f"Back in {listed}. You asked us to tell you.", headline="Back in stock.",
                    body=f"You asked us to tell you when it came back. {name} is here in {listed}.\n\nFirst come, first served.",
                    button_text="Get yours", sms_text=f"{name} is back in {listed}: morroofficial.com/product/{p['slug']}",
                    clear_tags=[f"restock:{p['slug']}"] + [f"restock:{p['slug']}:{s}" for s in ready]), 48)

            before = seen.get("total")
            if (total is not None and before is not None and 0 < total <= ALMOST_GONE < before
                    and not p.get("sold_out") and not p.get("hidden")):
                have = ", ".join(s for s in sizes if stock.left(p, s))
                await self.launch("almost_gone", m["almost_gone"], f"{p['slug']}:{now:%Y-%m-%d}", _message(
                    p, segment="not_customers", eyebrow="Almost gone", subject=f"{p['name']} is almost gone",
                    preheader=f"Only a few left, in {have}.", headline="Almost gone.",
                    body=f"Only a few of the {p['name']} are left, in {have}.\n\nOnce a size is gone, it's gone.",
                    button_text="Get yours", sms_text=f"{p['name']} is almost gone. Left in {have}: morroofficial.com/product/{p['slug']}"), 24)

            new_low = [s for s in low if s not in (seen.get("low") or [])]
            if new_low and not p.get("hidden"):
                alerts.append((p, new_low))
        if alerts and m["low_stock"] == "auto":
            lines = [f"{p['name']} in {s}: {f'{n} left' if (n := stock.left(p, s)) else 'sold out'}" for p, ss in alerts for s in ss]
            await notify.owner_note("Low stock" if len(lines) > 1 else lines[0], lines, "Open products", "/admin?tab=products")

    async def drop(self, m: dict, settings: dict):
        at = _parse(settings.get("drop_at"))
        if not settings.get("drop_mode") or not at or at > _utc():
            return
        if not await self._once("drop", at.isoformat()) or _utc() - at > timedelta(hours=12):
            return
        label = settings.get("drop_label") or "The drop"
        await self.launch("drop", m["drop"], at.isoformat(), _message(
            await self.db.products.find_one({"hidden": {"$ne": True}, "sold_out": {"$ne": True}}, sort=[("sort_order", 1)]),
            eyebrow="Out now", subject=f"{label} is live", preheader="It's out. Limited pieces.", headline=f"{label} is live.",
            body="It's out. Once a size is gone, it's gone.\n\nThank you for being part of the becoming.",
            button_text="Shop the drop", button_url="/shop", sms_text=f"{label} is live now: morroofficial.com/shop"), 12)

    async def sale(self, m: dict, settings: dict):
        sale = settings.get("sale")
        if not sales.is_live(sale):
            return
        now, start, end = _utc(), _parse(sale["starts_at"]), _parse(sale["ends_at"])
        view = sales.public_view(sale, await self.db.products.find({}).sort("sort_order", 1).to_list(200))
        if not view:
            return
        prod, name = view["product"], sale["name"]
        full = await self.db.products.find_one({"slug": prod["slug"]})
        price = f"${prod['price']:g}" if float(prod["price"]).is_integer() else f"${prod['price']:.2f}"
        was = f"${prod['compare_at']:g}" if float(prod["compare_at"]).is_integer() else f"${prod['compare_at']:.2f}"
        ends = f"{end.astimezone(sales.SHOP_TZ):%A at %-I:%M %p} New York time"
        if await self._once("sale_start", sale["id"]) and now - start < timedelta(hours=12) and end - now > LAST_HOURS:
            await self.launch("sale", m["sale"], f"start:{sale['id']}", _message(
                full, eyebrow="Sale", subject=f"{name}: {prod['name']} is {price}", preheader=f"Was {was}. Ends {ends}.",
                headline=f"{name}.", body=f"{prod['name']} is {price}, down from {was}.\n\nEnds {ends}.",
                button_text="Shop the sale", sms_text=f"{name}: {prod['name']} is {price}, was {was}. morroofficial.com/shop"), 12)
        if (end - now <= LAST_HOURS and end - now > timedelta(minutes=30) and end - start > timedelta(hours=18)
                and await self._once("sale_end", sale["id"])):
            left = (end - now).total_seconds() / 3600
            await self.launch("sale", m["sale"], f"end:{sale['id']}", _message(
                full, eyebrow="Last hours", subject=f"Last hours: {prod['name']} at {price}", preheader=f"Back to {was} after {ends}.",
                headline="Last hours.", body=f"{prod['name']} goes back to {was} after {ends}.",
                button_text="Shop the sale", sms_text=f"Last hours: {prod['name']} at {price}. morroofficial.com/shop"), left)

    async def checkouts(self, m: dict, settings: dict):
        """One reminder, an hour later, only to people already on the email list."""
        since = _parse(settings.get("checkout_since"))
        if m["checkout"] != "auto" or not since:
            return
        now = _utc()
        window = {"$gt": max(since, now - timedelta(hours=20)).isoformat(), "$lt": (now - timedelta(hours=1)).isoformat()}
        async for o in self.db.orders.find({"payment_status": {"$in": ["pending", "expired"]}, "created_at": window,
                                            "contact_email": {"$nin": [None, ""]}, "reminded": {"$ne": True}}):
            claimed = await self.db.orders.update_one({"_id": o["_id"], "reminded": {"$ne": True}}, {"$set": {"reminded": True}})
            if not claimed.modified_count:
                continue
            email = o["contact_email"]
            if await self.db.orders.find_one({"customer_email": {"$regex": f"^{re.escape(email)}$", "$options": "i"},
                                              "paid_at": {"$gt": o["created_at"]}}, {"_id": 1}):
                continue
            products, here = [], True
            for i in o.get("items", []):
                p = await self.db.products.find_one({"_id": stock.oid(i.get("product_id"))})
                here &= bool(p) and not p.get("sold_out") and not p.get("hidden") and stock.left(p, i.get("size")) != 0
                products += [sales.apply(p, settings.get("sale"))] if p else []
            if not here or not products:
                continue
            week = (now - timedelta(days=7)).isoformat()
            sub = await self.db.subscribers.find_one_and_update(
                {"email": email, "email_status": "subscribed", "$or": [{"reminded_at": {"$exists": False}}, {"reminded_at": {"$lt": week}}]},
                {"$set": {"reminded_at": now.isoformat()}})
            if sub:
                await notify.checkout_reminder(sub, {**o, "products": products[:4], "slug": products[0]["slug"]})
                await self.db.counters.update_one({"_id": "checkout_reminders"}, {"$inc": {"n": 1}}, upsert=True)

    async def tick(self):
        settings = await self.settings()
        m = modes(settings)
        for name, run in (("products", lambda: self.products(m)), ("drop", lambda: self.drop(m, settings)),
                          ("sale", lambda: self.sale(m, settings)), ("checkouts", lambda: self.checkouts(m, settings))):
            try:
                await run()
            except Exception:  # noqa: BLE001 — one rule failing never stops the others
                logger.exception("Automation %s", name)


def build_router(db, get_current_admin, get_settings_doc, deliver) -> APIRouter:
    r = APIRouter(prefix="/api/admin/automations")
    r.engine = Engine(db, get_settings_doc, deliver)

    async def view() -> dict:
        now = _utc().isoformat()
        wait = await db.campaigns.find({"status": "proposed", "expires_at": {"$gt": now}}).sort("created_at", -1).to_list(20)
        past = await db.campaigns.find({"created_by": "automation", "status": {"$in": ["sent", "failed", "scheduled", "cancelled"]}}
                                       ).sort("created_at", -1).to_list(10)
        reminders = await db.counters.find_one({"_id": "checkout_reminders"}) or {}

        def row(c):
            return {"id": str(c["_id"]), **{k: c.get(k) for k in (
                "rule", "status", "subject", "headline", "body", "sms_text", "sms_enabled", "send_email", "created_at",
                "sent_at", "scheduled_at", "expires_at", "audience_size", "results")}}
        return {"modes": modes(await get_settings_doc()), "waiting": [row(c) for c in wait], "history": [row(c) for c in past],
                "reminders": reminders.get("n", 0), "sms_ready": sms.enabled()}

    @r.get("")
    async def get(user: dict = Depends(get_current_admin)):
        return await view()

    @r.put("")
    async def save(req: Modes, user: dict = Depends(get_current_admin)):
        settings = await get_settings_doc()
        current = modes(settings)
        for k, v in req.modes.items():
            if k not in RULES or v not in RULES[k][0]:
                raise HTTPException(status_code=400, detail="Unknown setting")
        sets = {"automations": {**current, **req.modes}}
        if req.modes.get("checkout") == "auto" and current["checkout"] != "auto":
            sets["checkout_since"] = _utc().isoformat()  # never chase checkouts from before it was on
        await db.settings.update_one({"key": "site"}, {"$set": sets})
        return await view()

    @r.post("/{cid}/approve")
    async def approve(cid: str, user: dict = Depends(get_current_admin)):
        now = _utc().isoformat()
        c = await db.campaigns.find_one_and_update(
            {"_id": stock.oid(cid), "status": "proposed", "expires_at": {"$gt": now}},
            {"$set": {"status": "sending", "approved_by": user.get("email", "")}})
        if not c:
            raise HTTPException(status_code=400, detail="That message was already handled or is too old to send.")
        t = asyncio.create_task(deliver(c["_id"]))
        r.tasks.add(t)
        t.add_done_callback(r.tasks.discard)
        return await view()

    @r.post("/{cid}/dismiss")
    async def dismiss(cid: str, user: dict = Depends(get_current_admin)):
        await db.campaigns.update_one({"_id": stock.oid(cid), "status": "proposed"}, {"$set": {"status": "dismissed"}})
        return await view()

    r.tasks = set()
    return r
