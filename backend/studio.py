"""Studio back office: overview, orders, customers, drop campaigns, photo uploads, text replies.

Everything here is admin-only except /api/media/* (public images) and /api/sms/inbound
(Twilio's webhook, checked by signature).
"""
import asyncio
import csv
import io
import logging
import os
import re
from datetime import datetime, timezone, timedelta
from typing import List, Optional

import stripe
from bson import ObjectId, Binary
from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

import audience
import notify
import sales
import sms

logger = logging.getLogger(__name__)

PAID = ["paid", "refunded", "partially_refunded"]


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _oid(v: str) -> ObjectId:
    try:
        return ObjectId(v)
    except Exception:
        raise HTTPException(status_code=404, detail="Not found")


def _out(doc: dict) -> dict:
    doc = dict(doc)
    doc["id"] = str(doc.pop("_id"))
    return doc


# ---------- Models ----------

class ShipRequest(BaseModel):
    carrier: str = "usps"
    number: str = ""
    notify_customer: bool = True


class RefundRequest(BaseModel):
    amount: Optional[float] = None  # empty = refund what's left
    reason: str = ""


class NoteRequest(BaseModel):
    note: str = ""


class Campaign(BaseModel):
    subject: str = Field("", max_length=150)
    preheader: str = Field("", max_length=150)
    eyebrow: str = Field("", max_length=60)
    headline: str = Field("", max_length=120)
    body: str = Field("", max_length=4000)
    image: str = ""
    button_text: str = Field("Shop now", max_length=40)
    button_url: str = "/shop"
    product_ids: List[str] = Field(default_factory=list)
    segment: str = "all"
    send_email: bool = True
    sms_enabled: bool = False
    sms_text: str = Field("", max_length=320)


class CampaignSend(BaseModel):
    campaign: Campaign
    send_at: Optional[str] = None  # ISO time; empty = now


class TestSend(BaseModel):
    campaign: Campaign
    to: str = ""


class OrderList(BaseModel):
    ids: List[str]


# ---------- Audience segments ----------

def segment_filter(segment: str) -> dict:
    f: dict = {}
    if segment == "customers":
        f["is_customer"] = True
    elif segment == "not_customers":
        f["is_customer"] = {"$ne": True}
    elif segment.startswith("restocked:"):  # "restocked:hoodie:S,M" = waiting for the hoodie, or for S or M of it
        _, slug, sizes = (segment.split(":", 2) + ["", ""])[:3]
        f["tags"] = {"$in": [f"restock:{slug}"] + [f"restock:{slug}:{s}" for s in sizes.split(",") if s]}
    elif segment.startswith("restock:"):
        slug = re.escape(segment.split(":", 1)[1])
        f["tags"] = {"$regex": f"^restock:{slug}(:|$)"}
    return f


def email_filter(segment: str) -> dict:
    return {**segment_filter(segment), "email_status": "subscribed"}


def sms_filter(segment: str) -> dict:
    return {**segment_filter(segment), "sms_status": "subscribed", "phone": {"$nin": [None, ""]}}


def sms_body(text: str) -> str:
    text = (text or "").strip()
    if not text.upper().startswith("MORRO"):
        text = f"MORRO: {text}"
    if "STOP" not in text.upper():
        text += " Reply STOP to opt out."
    return text


# ---------- Images ----------

def _process_image(raw: bytes) -> tuple:
    from PIL import Image, ImageOps
    try:  # iPhone photos (HEIC)
        from pillow_heif import register_heif_opener
        register_heif_opener()
    except ImportError:
        pass
    img = Image.open(io.BytesIO(raw))
    if img.format == "JPEG":
        img.draft("RGB", (3600, 3600))  # decode big camera files at reduced size (saves memory)
    if img.width * img.height > 60_000_000:
        raise ValueError("too large")
    img = ImageOps.exif_transpose(img)
    if img.mode not in ("RGB", "L"):
        bg = Image.new("RGB", img.size, (255, 255, 255))
        bg.paste(img, mask=img.convert("RGBA").split()[-1])
        img = bg
    img = img.convert("RGB")
    out = {}
    for name, width in (("full", 1800), ("sm", 720)):
        copy = img.copy()
        copy.thumbnail((width, width * 2))
        buf = io.BytesIO()
        copy.save(buf, "JPEG", quality=84 if name == "full" else 80, optimize=True, progressive=True)
        out[name] = buf.getvalue()
    return out, img.size


def build_router(db, get_current_admin, get_settings_doc) -> APIRouter:
    r = APIRouter(prefix="/api")
    api_url = lambda: os.environ.get("API_URL", "").rstrip("/")  # noqa: E731

    # ----- Overview -----

    @r.get("/admin/overview")
    async def overview(user: dict = Depends(get_current_admin)):
        now = datetime.now(timezone.utc)
        orders = await db.orders.find({"payment_status": {"$in": PAID}}).sort("paid_at", -1).to_list(5000)

        def total(since=None):
            sel = [o for o in orders if not since or (o.get("paid_at") or "") >= since.isoformat()]
            gross = sum(o.get("amount") or 0 for o in sel)
            refunded = sum(o.get("refunded_amount") or 0 for o in sel)
            return {"sales": round(gross - refunded, 2), "orders": len(sel)}

        units = {}
        for o in orders:
            for i in o.get("items", []):
                key = i.get("name", "")
                units[key] = units.get(key, 0) + i.get("qty", 1)
        top = sorted(units.items(), key=lambda kv: -kv[1])[:5]
        week = (now - timedelta(days=7)).isoformat()
        all_time = total()
        settings = await get_settings_doc()
        last_campaign = await db.campaigns.find_one({"status": {"$nin": ["proposed", "dismissed"]}}, sort=[("created_at", -1)])
        return {
            "today": total(now.replace(hour=0, minute=0, second=0, microsecond=0)),
            "week": total(now - timedelta(days=7)),
            "month": total(now - timedelta(days=30)),
            "all": all_time,
            "average_order": round(all_time["sales"] / all_time["orders"], 2) if all_time["orders"] else 0,
            "to_ship": sum(1 for o in orders if o.get("payment_status") == "paid" and o.get("fulfillment_status") != "shipped"),
            "list": {
                "email": await db.subscribers.count_documents({"email_status": "subscribed"}),
                "sms": await db.subscribers.count_documents({"sms_status": {"$in": ["subscribed", "pending"]}}),
                "sms_confirmed": await db.subscribers.count_documents({"sms_status": "subscribed"}),
                "new_week": await db.subscribers.count_documents({"created_at": {"$gte": week}}),
            },
            "top_products": [{"name": k, "units": v} for k, v in top],
            "recent_orders": [_order_row(o) for o in orders[:6]],
            "drop": {"mode": bool(settings.get("drop_mode")), "at": settings.get("drop_at", ""),
                     "label": settings.get("drop_label", ""), "display": settings.get("drop_display_date", "")},
            "last_campaign": _campaign_row(last_campaign) if last_campaign else None,
            "sms_ready": sms.enabled(),
            "email_ready": bool(os.environ.get("RESEND_API_KEY")),
            "to_approve": await db.campaigns.count_documents({"status": "proposed", "expires_at": {"$gt": _now()}}),
            "in_person": await _in_person((now - timedelta(days=30)).isoformat()),
        }

    async def _in_person(since: str) -> dict:
        rows = await db.pos_sales.aggregate([
            {"$match": {"status": {"$in": ["counted", "needs_size"]}, "sold_at": {"$gte": since}}},
            {"$group": {"_id": None, "sales": {"$sum": "$amount"}, "items": {"$sum": "$qty"}}}]).to_list(1)
        return {"sales": round(rows[0]["sales"], 2), "items": rows[0]["items"]} if rows else {"sales": 0, "items": 0}

    async def emails_left() -> Optional[int]:
        """What's left of Resend's daily limit. None = no limit (a paid plan: set RESEND_DAILY_LIMIT to 0)."""
        limit = int(os.environ.get("RESEND_DAILY_LIMIT") or 100)
        if not limit:
            return None
        used = await db.counters.find_one({"_id": f"emails:{datetime.now(timezone.utc):%Y-%m-%d}"})
        return max(0, limit - ((used or {}).get("n") or 0))

    r.emails_left = emails_left

    # ----- Orders -----

    def _order_row(o: dict) -> dict:
        return {
            "id": str(o["_id"]), "order_number": o.get("order_number", ""), "amount": o.get("amount"),
            "customer_name": o.get("customer_name", ""), "customer_email": o.get("customer_email", ""),
            "items": sum(i.get("qty", 1) for i in o.get("items", [])),
            "paid_at": o.get("paid_at") or o.get("created_at"), "payment_status": o.get("payment_status"),
            "fulfillment_status": o.get("fulfillment_status") or "unfulfilled",
            "city": ((o.get("shipping") or {}).get("address") or {}).get("city", ""),
        }

    def _orders_query(status: str, q: str) -> dict:
        f: dict = {"payment_status": {"$in": PAID}}
        if status == "to_ship":
            f.update({"payment_status": "paid", "fulfillment_status": {"$ne": "shipped"}})
        elif status == "shipped":
            f["fulfillment_status"] = "shipped"
        elif status == "refunded":
            f["payment_status"] = {"$in": ["refunded", "partially_refunded"]}
        if q:
            rx = {"$regex": re.escape(q.strip()), "$options": "i"}
            f["$or"] = [{"order_number": rx}, {"customer_email": rx}, {"customer_name": rx}]
        return f

    @r.get("/admin/orders")
    async def list_orders(status: str = "all", q: str = "", user: dict = Depends(get_current_admin)):
        docs = await db.orders.find(_orders_query(status, q)).sort("paid_at", -1).to_list(500)
        counts = {
            "all": await db.orders.count_documents(_orders_query("all", "")),
            "to_ship": await db.orders.count_documents(_orders_query("to_ship", "")),
            "shipped": await db.orders.count_documents(_orders_query("shipped", "")),
            "refunded": await db.orders.count_documents(_orders_query("refunded", "")),
        }
        return {"items": [_order_row(o) for o in docs], "counts": counts}

    @r.get("/admin/orders/export")
    async def export_orders(status: str = "all", user: dict = Depends(get_current_admin)):
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["order", "date", "status", "shipping_status", "customer", "email", "phone", "items",
                    "total", "refunded", "ship_name", "address1", "address2", "city", "state", "zip", "country",
                    "carrier", "tracking"])
        async for o in db.orders.find(_orders_query(status, "")).sort("paid_at", -1):
            s = o.get("shipping") or {}
            a = s.get("address") or {}
            t = o.get("tracking") or {}
            w.writerow([o.get("order_number"), (o.get("paid_at") or "")[:10], o.get("payment_status"),
                        o.get("fulfillment_status") or "unfulfilled", o.get("customer_name"), o.get("customer_email"),
                        o.get("customer_phone"),
                        "; ".join(f"{i.get('name')} {i.get('color')}/{i.get('size')} x{i.get('qty')}" for i in o.get("items", [])),
                        o.get("amount"), o.get("refunded_amount") or 0, s.get("name"), a.get("line1"), a.get("line2"),
                        a.get("city"), a.get("state"), a.get("postal_code"), a.get("country"),
                        t.get("carrier"), t.get("number")])
        return Response(buf.getvalue(), media_type="text/csv",
                        headers={"Content-Disposition": "attachment; filename=morro-orders.csv"})

    @r.post("/admin/orders/packing-slips")
    async def packing_slips(req: OrderList, user: dict = Depends(get_current_admin)):
        docs = await db.orders.find({"_id": {"$in": [_oid(i) for i in req.ids]}}).to_list(200)
        return [_out(d) for d in docs]

    @r.get("/admin/orders/{order_id}")
    async def get_order(order_id: str, user: dict = Depends(get_current_admin)):
        o = await db.orders.find_one({"_id": _oid(order_id)})
        if not o:
            raise HTTPException(status_code=404, detail="Order not found")
        o = _out(o)
        o["tracking_url"] = notify.tracking_url((o.get("tracking") or {}).get("carrier"), (o.get("tracking") or {}).get("number"))
        email = (o.get("customer_email") or "").lower()
        o["customer_orders"] = await db.orders.count_documents({"customer_email": {"$regex": f"^{re.escape(email)}$", "$options": "i"},
                                                                "payment_status": {"$in": PAID}}) if email else 0
        o.pop("session_id", None)
        return o

    @r.post("/admin/orders/{order_id}/ship")
    async def ship_order(order_id: str, req: ShipRequest, user: dict = Depends(get_current_admin)):
        o = await db.orders.find_one({"_id": _oid(order_id)})
        if not o or o.get("payment_status") not in PAID:
            raise HTTPException(status_code=404, detail="Order not found")
        tracking = {"carrier": req.carrier.lower().strip(), "number": req.number.strip().replace(" ", "")}
        sets = {"fulfillment_status": "shipped", "tracking": tracking, "updated_at": _now()}
        if o.get("fulfillment_status") != "shipped":
            sets["shipped_at"] = _now()
        o = await db.orders.find_one_and_update({"_id": o["_id"]}, {"$set": sets}, return_document=True)
        emailed = False
        if req.notify_customer:
            emailed = await notify.order_shipped(o)
            if emailed:
                await db.orders.update_one({"_id": o["_id"]}, {"$set": {"shipped_email_at": _now()}})
        return {"ok": True, "emailed": emailed}

    @r.post("/admin/orders/{order_id}/unship")
    async def unship_order(order_id: str, user: dict = Depends(get_current_admin)):
        await db.orders.update_one({"_id": _oid(order_id)}, {"$set": {"fulfillment_status": "unfulfilled", "updated_at": _now()}})
        return {"ok": True}

    @r.post("/admin/orders/{order_id}/refund")
    async def refund_order(order_id: str, req: RefundRequest, user: dict = Depends(get_current_admin)):
        o = await db.orders.find_one({"_id": _oid(order_id)})
        if not o or o.get("payment_status") not in ("paid", "partially_refunded"):
            raise HTTPException(status_code=400, detail="This order can't be refunded.")
        pi = o.get("stripe_payment_intent_id")
        if not pi:
            raise HTTPException(status_code=400, detail="No Stripe payment is linked to this order.")
        left = round((o.get("amount") or 0) - (o.get("refunded_amount") or 0), 2)
        amount = round(req.amount, 2) if req.amount else left
        if amount <= 0 or amount > left + 0.001:
            raise HTTPException(status_code=400, detail=f"Refund must be between $0.01 and ${left:.2f}.")
        try:
            refund = await asyncio.to_thread(stripe.Refund.create, payment_intent=pi, amount=int(round(amount * 100)),
                                             metadata={"order_number": o.get("order_number", "")})
        except stripe.error.StripeError as e:
            raise HTTPException(status_code=400, detail=getattr(e, "user_message", None) or "Stripe couldn't refund this payment.")
        total_refunded = round((o.get("refunded_amount") or 0) + amount, 2)
        status = "refunded" if total_refunded >= (o.get("amount") or 0) - 0.001 else "partially_refunded"
        await db.orders.update_one({"_id": o["_id"]}, {
            "$set": {"refunded_amount": total_refunded, "payment_status": status, "updated_at": _now()},
            "$push": {"refunds": {"id": refund.id, "amount": amount, "reason": req.reason[:200], "at": _now()}}})
        return {"ok": True, "status": status, "refunded_amount": total_refunded}

    @r.put("/admin/orders/{order_id}/note")
    async def order_note(order_id: str, req: NoteRequest, user: dict = Depends(get_current_admin)):
        await db.orders.update_one({"_id": _oid(order_id)}, {"$set": {"note": req.note[:2000], "updated_at": _now()}})
        return {"ok": True}

    # ----- Customers -----

    @r.get("/admin/customers")
    async def customers(q: str = "", user: dict = Depends(get_current_admin)):
        match: dict = {"payment_status": {"$in": PAID}, "customer_email": {"$nin": [None, ""]}}
        if q:
            rx = {"$regex": re.escape(q.strip()), "$options": "i"}
            match["$or"] = [{"customer_email": rx}, {"customer_name": rx}, {"customer_phone": rx}]
        pipeline = [
            {"$match": match},
            {"$sort": {"paid_at": 1}},
            {"$group": {"_id": {"$toLower": "$customer_email"}, "name": {"$last": "$customer_name"},
                        "phone": {"$last": "$customer_phone"}, "orders": {"$sum": 1},
                        "spent": {"$sum": {"$subtract": [{"$ifNull": ["$amount", 0]}, {"$ifNull": ["$refunded_amount", 0]}]}},
                        "first": {"$first": "$paid_at"}, "last": {"$last": "$paid_at"},
                        "city": {"$last": "$shipping.address.city"}, "state": {"$last": "$shipping.address.state"}}},
            {"$sort": {"last": -1}},
            {"$limit": 1000},
        ]
        rows = await db.orders.aggregate(pipeline).to_list(1000)
        subs = {s["email"]: s async for s in db.subscribers.find(
            {"email": {"$in": [r_["_id"] for r_ in rows]}}, {"email": 1, "email_status": 1, "sms_status": 1})}
        out = []
        for c in rows:
            s = subs.get(c["_id"], {})
            out.append({"email": c["_id"], "name": c.get("name") or "", "phone": c.get("phone") or "",
                        "orders": c["orders"], "spent": round(c["spent"], 2), "first": c.get("first"),
                        "last": c.get("last"), "place": ", ".join(x for x in [c.get("city"), c.get("state")] if x),
                        "email_list": s.get("email_status") == "subscribed",
                        "texts": s.get("sms_status") in ("subscribed", "pending")})
        return {"items": out, "total": len(out),
                "repeat": sum(1 for c in out if c["orders"] > 1),
                "spent": round(sum(c["spent"] for c in out), 2)}

    @r.get("/admin/customers/orders")
    async def customer_orders(email: str, user: dict = Depends(get_current_admin)):
        docs = await db.orders.find({"customer_email": {"$regex": f"^{re.escape(email)}$", "$options": "i"},
                                     "payment_status": {"$in": PAID}}).sort("paid_at", -1).to_list(200)
        return [_order_row(o) for o in docs]

    # ----- Campaigns -----

    def _campaign_row(c: dict) -> dict:
        return _out(c)

    async def _products_for(c: dict) -> list:
        ids = [i for i in c.get("product_ids", []) if ObjectId.is_valid(i)]
        if not ids:
            return []
        docs = await db.products.find({"_id": {"$in": [ObjectId(i) for i in ids]}}).to_list(10)
        sale = (await get_settings_doc()).get("sale")
        docs = [sales.apply(d, sale) for d in docs]
        order = {v: n for n, v in enumerate(ids)}
        return sorted(docs, key=lambda d: order.get(str(d["_id"]), 99))

    @r.get("/admin/campaigns/audience")
    async def campaign_audience(segment: str = "all", user: dict = Depends(get_current_admin)):
        restock = {}
        async for s in db.subscribers.find({"tags": {"$regex": "^restock:"}, "email_status": "subscribed"}, {"tags": 1}):
            for t in s.get("tags", []):
                if t.startswith("restock:"):
                    slug = t.split(":")[1]
                    restock[slug] = restock.get(slug, 0) + 1
        return {
            "emails": await db.subscribers.count_documents(email_filter(segment)),
            "sms": await db.subscribers.count_documents(sms_filter(segment)),
            "sms_pending": await db.subscribers.count_documents({**segment_filter(segment), "sms_status": "pending"}),
            "sms_ready": sms.enabled(),
            "email_ready": bool(os.environ.get("RESEND_API_KEY")),
            "emails_left": await r.emails_left(),
            "restock": restock,
        }

    @r.post("/admin/campaigns/preview")
    async def campaign_preview(c: Campaign, user: dict = Depends(get_current_admin)):
        data = c.model_dump()
        return {"html": notify.campaign_html(data, await _products_for(data), ""),
                "sms": sms_body(c.sms_text) if c.sms_enabled else ""}

    @r.post("/admin/campaigns/test")
    async def campaign_test(req: TestSend, user: dict = Depends(get_current_admin)):
        to = (req.to or os.environ.get("OWNER_EMAIL") or user.get("email") or "").strip()
        data = req.campaign.model_dump()
        ok = await notify.send_email(to, "[TEST] " + (data["subject"] or data["headline"]),
                                     notify.campaign_html(data, await _products_for(data), ""))
        if not ok:
            raise HTTPException(status_code=502, detail="The test email didn't send. Check that email is connected.")
        return {"ok": True, "to": to}

    @r.get("/admin/campaigns")
    async def list_campaigns(user: dict = Depends(get_current_admin)):
        docs = await db.campaigns.find({"status": {"$nin": ["proposed", "dismissed"]}}).sort("created_at", -1).to_list(50)
        return [_campaign_row(d) for d in docs]

    @r.post("/admin/campaigns")
    async def create_campaign(req: CampaignSend, user: dict = Depends(get_current_admin)):
        c = req.campaign
        if c.send_email and not (c.subject.strip() and c.headline.strip()):
            raise HTTPException(status_code=400, detail="Add a subject line and a headline.")
        if c.sms_enabled and not c.sms_text.strip():
            raise HTTPException(status_code=400, detail="Write the text message, or turn texts off.")
        if not c.send_email and not c.sms_enabled:
            raise HTTPException(status_code=400, detail="Choose email, text, or both.")
        when = None
        if req.send_at:
            try:
                when = datetime.fromisoformat(req.send_at.replace("Z", "+00:00"))
            except ValueError:
                raise HTTPException(status_code=400, detail="That send time isn't valid.")
            if when <= datetime.now(timezone.utc) + timedelta(minutes=1):
                when = None
        doc = {**c.model_dump(), "status": "scheduled" if when else "sending",
               "scheduled_at": when.isoformat() if when else None, "created_at": _now(),
               "created_by": user.get("email", ""),
               "audience_size": {"emails": await db.subscribers.count_documents(email_filter(c.segment)) if c.send_email else 0,
                                 "sms": await db.subscribers.count_documents(sms_filter(c.segment)) if c.sms_enabled else 0}}
        res = await db.campaigns.insert_one(doc)
        if not when:
            asyncio.create_task(_deliver(res.inserted_id))
        return _campaign_row({**doc, "_id": res.inserted_id})

    @r.post("/admin/campaigns/{cid}/cancel")
    async def cancel_campaign(cid: str, user: dict = Depends(get_current_admin)):
        res = await db.campaigns.update_one({"_id": _oid(cid), "status": "scheduled"},
                                            {"$set": {"status": "cancelled", "cancelled_at": _now()}})
        if not res.modified_count:
            raise HTTPException(status_code=400, detail="Only scheduled sends can be cancelled.")
        return {"ok": True}

    async def _deliver(cid):
        # Claim it so a send can never go out twice (e.g. two servers, or a restart mid-loop).
        c = await db.campaigns.find_one_and_update(
            {"_id": cid, "status": {"$in": ["sending", "scheduled"]}, "started_at": {"$exists": False}},
            {"$set": {"status": "sending", "started_at": _now()}}, return_document=True)
        if not c:
            return
        if c.get("expires_at") and c["expires_at"] < _now():
            await db.campaigns.update_one({"_id": cid}, {"$set": {"status": "cancelled", "cancelled_at": _now(),
                                                                  "results": {"emails": 0, "sms_note": "Too late to be useful, so it wasn't sent."}}})
            return
        results = {"emails": 0, "email_failed": 0, "sms": 0, "sms_failed": 0}
        try:
            if c.get("send_email"):
                recips = [{"email": s["email"], "token": s.get("token", "")}
                          async for s in db.subscribers.find(email_filter(c.get("segment", "all")), {"email": 1, "token": 1})]
                res = await notify.send_campaign(c, await _products_for(c), recips)
                results["emails"], results["email_failed"] = res["sent"], res["failed"]
                if res.get("error"):
                    results["error"] = res["error"]
                if res.get("refused") and res["sent"]:
                    # Take dead addresses off the list so they don't count in the next send.
                    results["refused"] = res["refused"]
                    await db.subscribers.update_many({"email": {"$in": res["refused"]}},
                                                     {"$set": {"email_status": "invalid", "updated_at": _now()}})
            later = None
            if c.get("sms_enabled") and sms.enabled() and not sms.in_hours():
                later = sms.next_open()
                await db.campaigns.insert_one({
                    **{k: v for k, v in c.items() if k not in ("_id", "started_at", "auto_key", "results")},
                    "send_email": False, "status": "scheduled", "scheduled_at": later.isoformat(), "created_at": _now(),
                    "audience_size": {"emails": 0, "sms": await db.subscribers.count_documents(sms_filter(c.get("segment", "all")))}})
                results["sms_note"] = "Texts are set for 11 AM New York time. Texting hours are 11 AM to 9 PM."
            elif c.get("sms_enabled") and sms.enabled():
                body = sms_body(c.get("sms_text", ""))
                # Two people can share a phone. One text each number.
                for phone in await db.subscribers.distinct("phone", sms_filter(c.get("segment", "all"))):
                    ok = await sms.send(phone, body)
                    results["sms" if ok else "sms_failed"] += 1
                    await asyncio.sleep(0.15)
            elif c.get("sms_enabled"):
                results["sms_note"] = "Texts weren't sent: they aren't switched on yet."
            delivered = results["emails"] + results["sms"]
            # Part-sent counts as sent (the reason shows underneath), so nobody resends to everyone.
            if c.get("clear_tags") and not later and delivered:
                # They've been told, so they come off the waiting list.
                await db.subscribers.update_many({"tags": {"$in": c["clear_tags"]}}, {"$pullAll": {"tags": c["clear_tags"]}})
            status = "failed" if not delivered and (results.get("error") or results["email_failed"] or results["sms_failed"]) else "sent"
        except Exception as e:  # noqa: BLE001
            logger.exception("Campaign failed")
            results["error"] = str(e)[:300]
            status = "failed"
        await db.campaigns.update_one({"_id": cid}, {"$set": {"status": status, "sent_at": _now(), "results": results}})

    r.deliver = _deliver

    async def run_due():
        now = _now()
        async for c in db.campaigns.find({"status": "scheduled", "scheduled_at": {"$lte": now}}, {"_id": 1}):
            await _deliver(c["_id"])

    async def scheduler():
        while True:
            try:
                await run_due()
            except Exception as e:  # noqa: BLE001
                logger.error("Scheduler: %s", e)
            await asyncio.sleep(30)

    r.scheduler = scheduler  # started by server.py on boot

    # ----- SMS -----

    @r.post("/admin/sms/confirm-pending")
    async def confirm_pending(user: dict = Depends(get_current_admin)):
        if not sms.enabled():
            raise HTTPException(status_code=400, detail="Texts aren't switched on yet. See Connections.")
        if not sms.in_hours():
            raise HTTPException(status_code=400, detail="Texts go out 11 AM to 9 PM New York time. Try again then.")
        sent, asked = 0, set()
        async for s in db.subscribers.find({"sms_status": "pending", "sms_confirm_sent_at": {"$in": [None]},
                                            "phone": {"$nin": [None, ""]}}):
            if s["phone"] in asked:  # same phone under another email: one question is enough
                await db.subscribers.update_one({"_id": s["_id"]}, {"$set": {"sms_confirm_sent_at": _now()}})
                continue
            asked.add(s["phone"])
            if await audience.send_sms_confirm(db, s):
                sent += 1
            await asyncio.sleep(0.15)
        return {"sent": sent}

    @r.post("/sms/inbound")
    async def sms_inbound(request: Request):
        form = dict(await request.form())
        url = f"{api_url()}/api/sms/inbound" if api_url() else str(request.url)
        if not sms.valid_signature(url, form, request.headers.get("X-Twilio-Signature", "")):
            raise HTTPException(status_code=403, detail="Bad signature")
        phone, word = form.get("From", ""), sms.keyword(form.get("Body", ""))
        reply = ""
        # The same phone can be on the list under more than one email. Y and STOP count for all of them.
        for sub in await db.subscribers.find({"phone": phone}).to_list(50) if phone and word else []:
            event = {"channel": "sms", "at": _now(), "source": "sms-reply", "phone": phone,
                     "version": audience.CONSENT_VERSION, "text": f'Replied "{form.get("Body", "").strip()[:20]}"'}
            if word == "yes" and sub.get("sms_status") == "pending":
                await db.subscribers.update_one({"_id": sub["_id"]}, {
                    "$set": {"sms_status": "subscribed", "sms_confirmed_at": _now()},
                    "$push": {"consents": {**event, "action": "opt_in", "text": event["text"] + " to: " + sms.CONFIRM_TEXT}}})
                reply = sms.WELCOME_TEXT
            elif word == "stop" and sub.get("sms_status") != "unsubscribed":
                await db.subscribers.update_one({"_id": sub["_id"]}, {
                    "$set": {"sms_status": "unsubscribed"}, "$push": {"consents": {**event, "action": "opt_out"}}})
            elif word == "start" and sub.get("sms_status") == "unsubscribed":
                await db.subscribers.update_one({"_id": sub["_id"]}, {
                    "$set": {"sms_status": "subscribed"}, "$push": {"consents": {**event, "action": "opt_in"}}})
        # STOP / START / HELP replies come from Twilio's built-in opt-out handling, so we only answer "Y".
        twiml = f"<Response><Message>{reply}</Message></Response>" if reply else "<Response/>"
        return Response(twiml, media_type="application/xml")

    # ----- Images -----

    @r.post("/admin/upload")
    async def upload(request: Request, file: UploadFile = File(...), user: dict = Depends(get_current_admin)):
        raw = await file.read()
        if len(raw) > 25 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="That photo is over 25 MB. Export a smaller copy and try again.")
        try:
            variants, size = await asyncio.to_thread(_process_image, raw)
        except Exception:
            raise HTTPException(status_code=400, detail="That file isn't a photo we can read. Use JPG, PNG, WEBP or HEIC.")
        res = await db.media.insert_one({
            "full": Binary(variants["full"]), "sm": Binary(variants["sm"]), "width": size[0], "height": size[1],
            "name": (file.filename or "")[:120], "created_at": _now()})
        base = api_url() or str(request.base_url).rstrip("/")
        return {"url": f"{base}/api/media/{res.inserted_id}.jpg", "width": size[0], "height": size[1]}

    @r.get("/media/{name}")
    async def media(name: str):
        m = re.fullmatch(r"([0-9a-f]{24})(-sm)?\.jpg", name)
        if not m:
            raise HTTPException(status_code=404)
        doc = await db.media.find_one({"_id": ObjectId(m.group(1))}, {"sm" if m.group(2) else "full": 1})
        if not doc:
            raise HTTPException(status_code=404)
        return Response(bytes(doc["sm" if m.group(2) else "full"]), media_type="image/jpeg",
                        headers={"Cache-Control": "public, max-age=31536000, immutable"})

    return r

