"""The MORRO list: everyone who asked to hear about drops, by email and/or text.

The list lives in our own database (the `subscribers` collection) so the brand owns it
outright. Email and SMS providers only deliver messages; they never hold the master copy.

Every opt-in and opt-out is logged with the exact wording the person agreed to, when,
where on the site, and from which IP. That record is what protects the business if a
consent question ever comes up (TCPA for texts, CAN-SPAM for email).
"""
import asyncio
import csv
import io
import re
import secrets
import time
from collections import defaultdict, deque
from datetime import datetime, timezone, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, EmailStr, Field

import notify
import sms

# Wording shown next to each form. Bump the version whenever the text on the site changes,
# so every record points at the exact words that person saw.
CONSENT_VERSION = "2026-12-11"
EMAIL_CONSENT = ("By joining, you agree to receive emails from MORRO OFFICIAL about restocks and news. "
                 "Unsubscribe any time. See our Privacy Policy.")
SMS_CONSENT = ("By submitting your number, you agree to receive recurring automated marketing text messages "
               "(such as restock alerts and news) from MORRO OFFICIAL at the number provided. Consent is not a "
               "condition of purchase. Message frequency varies. Message and data rates may apply. "
               "Reply HELP for help or STOP to cancel. See our SMS Terms and Privacy Policy.")
CHECKOUT_CONSENT = "Opted in to promotional emails at Stripe checkout."

SOURCES = {"popup", "drop-page", "home", "teaser", "restock", "checkout", "footer", "import", "other"}

_now = lambda: datetime.now(timezone.utc).isoformat()  # noqa: E731


def normalize_phone(raw: str) -> Optional[str]:
    """US numbers to E.164 (+15551234567). Returns None if it isn't a usable US number."""
    digits = re.sub(r"\D", "", raw or "")
    if len(digits) == 11 and digits.startswith("1"):
        digits = digits[1:]
    if len(digits) != 10 or digits[0] in "01":
        return None
    return "+1" + digits


def _mask_email(email: str) -> str:
    name, _, domain = (email or "").partition("@")
    return (name[:2] + "•••@" + domain) if domain else ""


def _mask_phone(phone: str) -> str:
    return f"•••• {phone[-4:]}" if phone else ""


# Small in-memory limiter: enough to stop a script hammering the form.
_hits = defaultdict(deque)


def _rate_limited(ip: str, limit: int = 8, window: int = 60) -> bool:
    q, now = _hits[ip], time.monotonic()
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        return True
    q.append(now)
    return False


def _client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    return (fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else "")) or ""


class SubscribeRequest(BaseModel):
    email: EmailStr
    phone: str = ""
    sms_consent: bool = False
    source: str = "other"
    tag: str = ""
    page: str = ""
    utm: dict = Field(default_factory=dict)
    website: str = ""  # honeypot: people never see this field, bots fill it in


class LegacyNewsletterRequest(BaseModel):
    email: EmailStr
    phone: str = ""
    tag: str = "general"


class UnsubscribeRequest(BaseModel):
    token: str
    channel: str = "email"  # email | sms | all


class ResubscribeRequest(BaseModel):
    token: str


def _clean_utm(utm: dict) -> dict:
    keys = ("utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "ref")
    return {k: str(utm[k])[:120] for k in keys if utm.get(k)}


def public_view(doc: dict) -> dict:
    return {
        "email": _mask_email(doc.get("email", "")),
        "phone": _mask_phone(doc.get("phone") or ""),
        "email_status": doc.get("email_status"),
        "sms_status": doc.get("sms_status"),
    }


def admin_view(doc: dict) -> dict:
    return {
        "id": str(doc["_id"]),
        "email": doc.get("email", ""),
        "phone": doc.get("phone") or "",
        "email_status": doc.get("email_status"),
        "sms_status": doc.get("sms_status"),
        "first_source": doc.get("first_source", ""),
        "sources": doc.get("sources", []),
        "tags": doc.get("tags", []),
        "is_customer": bool(doc.get("is_customer")),
        "orders_count": doc.get("orders_count", 0),
        "utm": doc.get("utm", {}),
        "created_at": doc.get("created_at", ""),
        "email_consent_at": doc.get("email_consent_at", ""),
        "sms_consent_at": doc.get("sms_consent_at", ""),
    }


async def upsert_subscriber(db, *, email: str, phone: Optional[str] = None, sms_consent: bool = False,
                            source: str = "other", tag: str = "", page: str = "", utm: Optional[dict] = None,
                            ip: str = "", ua: str = "", email_text: str = EMAIL_CONSENT,
                            customer: bool = False) -> tuple:
    """Add or update someone on the list. Returns (doc, is_new_email_subscriber)."""
    email = email.lower().strip()
    source = source if source in SOURCES else "other"
    now = _now()
    existing = await db.subscribers.find_one({"email": email})
    consent_base = {"source": source, "page": page[:200], "ip": ip, "ua": ua[:300],
                    "version": CONSENT_VERSION, "at": now}
    events = []
    set_fields = {"updated_at": now}
    add_to_set = {"sources": source}
    if tag:
        add_to_set["tags"] = tag[:80]

    newly_subscribed = not existing or existing.get("email_status") != "subscribed"
    if newly_subscribed:
        set_fields.update({"email_status": "subscribed", "email_consent_at": now})
        events.append({**consent_base, "channel": "email", "action": "opt_in", "text": email_text})

    if phone and sms_consent:
        prev = existing or {}
        if prev.get("phone") != phone or prev.get("sms_status") not in ("subscribed", "pending"):
            # "pending" until the confirmation text is answered (double opt-in) once SMS sending is live.
            set_fields.update({"phone": phone, "sms_status": "pending", "sms_consent_at": now, "sms_confirm_sent_at": None})
            events.append({**consent_base, "channel": "sms", "action": "opt_in", "text": SMS_CONSENT,
                           "phone": phone})
    if customer:
        set_fields["is_customer"] = True

    update = {"$set": set_fields, "$addToSet": add_to_set}
    if events:
        update["$push"] = {"consents": {"$each": events}}
    if not existing:
        update["$setOnInsert"] = {
            "email": email, "token": secrets.token_urlsafe(18), "first_source": source,
            "utm": _clean_utm(utm or {}), "created_at": now, "orders_count": 0,
            **({} if "sms_status" in set_fields else {"sms_status": None, "phone": None}),
        }
    doc =await db.subscribers.find_one_and_update({"email": email}, update, upsert=True, return_document=True)
    return doc, newly_subscribed


async def record_buyer(db, order: dict, promo_opt_in: bool):
    """Called once per paid order. Buyers who ticked the promotions box join the list."""
    email = (order.get("customer_email") or "").lower().strip()
    if not email:
        return
    inc = {"$inc": {"orders_count": 1}, "$set": {"is_customer": True, "last_order_at": _now()}}
    if promo_opt_in:
        await upsert_subscriber(db, email=email, source="checkout", tag="customer",
                                email_text=CHECKOUT_CONSENT, customer=True)
    await db.subscribers.update_one({"email": email}, inc)


async def ensure_indexes(db):
    await db.subscribers.create_index("email", unique=True)
    await db.subscribers.create_index("token", unique=True, sparse=True)
    await db.subscribers.create_index("created_at")


async def migrate_legacy(db):
    """Fold the old `newsletter` collection into `subscribers` (runs once, safe to repeat)."""
    async for old in db.newsletter.find({"migrated": {"$ne": True}}):
        email = (old.get("email") or "").lower().strip()
        if not email:
            continue
        source = {"early-access": "drop-page", "drop-02": "teaser", "drop-02-list": "home"}.get(old.get("tag"), "import")
        phone = normalize_phone(old.get("phone", ""))
        await upsert_subscriber(db, email=email, phone=phone, sms_consent=bool(phone), source=source,
                                tag=old.get("tag", ""), email_text="Joined before consent logging (legacy form).")
        await db.subscribers.update_one({"email": email, "created_at": {"$gt": old.get("created_at", "")}},
                                        {"$set": {"created_at": old.get("created_at", _now())}})
        await db.newsletter.update_one({"_id": old["_id"]}, {"$set": {"migrated": True}})


async def send_sms_confirm(db, doc: dict) -> bool:
    """Double opt-in: texts "Reply Y to confirm". No-op until Twilio is connected."""
    if not sms.enabled() or not doc.get("phone"):
        return False
    if await sms.send(doc["phone"], sms.CONFIRM_TEXT):
        await db.subscribers.update_one({"_id": doc["_id"]}, {"$set": {"sms_confirm_sent_at": _now()}})
        return True
    return False


def build_router(db, get_current_admin) -> APIRouter:
    r = APIRouter(prefix="/api")

    async def _subscribe(req: SubscribeRequest, request: Request) -> dict:
        if req.website:  # bot filled the hidden field; pretend it worked
            return {"ok": True, "sms": None}
        if _rate_limited(_client_ip(request)):
            raise HTTPException(status_code=429, detail="Too many tries. Wait a minute and try again.")
        phone = None
        if req.sms_consent:
            phone = normalize_phone(req.phone)
            if not phone:
                raise HTTPException(status_code=400, detail="Enter a valid US mobile number.")
        doc, is_new = await upsert_subscriber(
            db, email=str(req.email), phone=phone, sms_consent=req.sms_consent, source=req.source,
            tag=req.tag, page=req.page, utm=req.utm, ip=_client_ip(request),
            ua=request.headers.get("user-agent", ""))
        if is_new:
            asyncio.create_task(notify.welcome(doc))
        if phone and doc.get("sms_status") == "pending" and not doc.get("sms_confirm_sent_at"):
            asyncio.create_task(send_sms_confirm(db, doc))
        return {"ok": True, "sms": doc.get("sms_status") if phone else None}

    @r.post("/subscribe")
    async def subscribe(req: SubscribeRequest, request: Request):
        return await _subscribe(req, request)

    @r.post("/newsletter")  # older cached pages still post here
    async def legacy_subscribe(req: LegacyNewsletterRequest, request: Request):
        source = {"early-access": "drop-page", "drop-02": "teaser", "drop-02-list": "home"}.get(req.tag, "other")
        phone_ok = bool(normalize_phone(req.phone))
        return await _subscribe(SubscribeRequest(email=req.email, phone=req.phone, sms_consent=phone_ok,
                                                 source=source, tag=req.tag), request)

    @r.get("/subscription/{token}")
    async def subscription(token: str):
        doc = await db.subscribers.find_one({"token": token})
        if not doc:
            raise HTTPException(status_code=404, detail="This link isn't valid anymore.")
        return public_view(doc)

    async def _unsubscribe(token: str, channel: str, request: Request) -> dict:
        doc = await db.subscribers.find_one({"token": token})
        if not doc:
            raise HTTPException(status_code=404, detail="This link isn't valid anymore.")
        now, events, sets = _now(), [], {"updated_at": _now()}
        base = {"action": "opt_out", "source": "unsubscribe-page", "ip": _client_ip(request), "at": now}
        if channel in ("email", "all") and doc.get("email_status") == "subscribed":
            sets["email_status"] = "unsubscribed"
            events.append({**base, "channel": "email"})
        if channel in ("sms", "all") and doc.get("sms_status") in ("subscribed", "pending"):
            sets["sms_status"] = "unsubscribed"
            events.append({**base, "channel": "sms"})
        update = {"$set": sets}
        if events:
            update["$push"] = {"consents": {"$each": events}}
        doc = await db.subscribers.find_one_and_update({"_id": doc["_id"]}, update, return_document=True)
        return public_view(doc)

    @r.post("/unsubscribe")
    async def unsubscribe(req: UnsubscribeRequest, request: Request):
        if req.channel not in ("email", "sms", "all"):
            raise HTTPException(status_code=400, detail="Unknown channel")
        return await _unsubscribe(req.token, req.channel, request)

    @r.post("/unsubscribe/one-click")  # RFC 8058: Gmail/Apple Mail's built-in unsubscribe button
    async def one_click(request: Request, t: str = Query(...)):
        await _unsubscribe(t, "email", request)
        return {"ok": True}

    @r.post("/resubscribe")
    async def resubscribe(req: ResubscribeRequest, request: Request):
        doc = await db.subscribers.find_one({"token": req.token})
        if not doc:
            raise HTTPException(status_code=404, detail="This link isn't valid anymore.")
        doc, _ = await upsert_subscriber(db, email=doc["email"], source="other", page="/unsubscribe",
                                         ip=_client_ip(request), ua=request.headers.get("user-agent", ""))
        return public_view(doc)

    # ---------- Studio ----------

    def _filter(q: str, channel: str, source: str) -> dict:
        f = {}
        if q:
            f["$or"] = [{"email": {"$regex": re.escape(q.lower())}}, {"phone": {"$regex": re.escape(q)}}]
        if channel == "email":
            f["email_status"] = "subscribed"
        elif channel == "sms":
            f["sms_status"] = {"$in": ["subscribed", "pending"]}
        elif channel == "customers":
            f["is_customer"] = True
        elif channel == "unsubscribed":
            f["email_status"] = "unsubscribed"
        if source:
            f["sources"] = source
        return f

    @r.get("/admin/subscribers")
    async def list_subscribers(q: str = "", channel: str = "", source: str = "",
                               page: int = Query(1, ge=1), limit: int = Query(50, ge=1, le=200),
                               user: dict = Depends(get_current_admin)):
        f = _filter(q, channel, source)
        total = await db.subscribers.count_documents(f)
        docs = await db.subscribers.find(f).sort("created_at", -1).skip((page - 1) * limit).limit(limit).to_list(limit)
        week_ago = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()
        stats = {
            "email": await db.subscribers.count_documents({"email_status": "subscribed"}),
            "sms": await db.subscribers.count_documents({"sms_status": {"$in": ["subscribed", "pending"]}}),
            "customers": await db.subscribers.count_documents({"is_customer": True, "email_status": "subscribed"}),
            "new_week": await db.subscribers.count_documents({"created_at": {"$gte": week_ago}}),
            "unsubscribed": await db.subscribers.count_documents({"email_status": "unsubscribed"}),
        }
        by_source = await db.subscribers.aggregate([
            {"$group": {"_id": "$first_source", "n": {"$sum": 1}}}, {"$sort": {"n": -1}}]).to_list(20)
        stats["by_source"] = [{"source": s["_id"] or "other", "count": s["n"]} for s in by_source]
        return {"items": [admin_view(d) for d in docs], "total": total, "page": page, "stats": stats}

    @r.get("/admin/subscribers/export")
    async def export_subscribers(channel: str = "", source: str = "", q: str = "",
                                 user: dict = Depends(get_current_admin)):
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["email", "email_status", "email_consent_at", "phone", "sms_status", "sms_consent_at",
                    "first_source", "sources", "tags", "customer", "orders", "joined", "utm_source", "utm_campaign"])
        async for d in db.subscribers.find(_filter(q, channel, source)).sort("created_at", -1):
            utm = d.get("utm") or {}
            w.writerow([d.get("email", ""), d.get("email_status", ""), d.get("email_consent_at", ""),
                        d.get("phone") or "", d.get("sms_status") or "", d.get("sms_consent_at", ""),
                        d.get("first_source", ""), " ".join(d.get("sources", [])), " ".join(d.get("tags", [])),
                        "yes" if d.get("is_customer") else "", d.get("orders_count", 0), d.get("created_at", ""),
                        utm.get("utm_source", ""), utm.get("utm_campaign", "")])
        name = f"morro-subscribers-{datetime.now(timezone.utc):%Y-%m-%d}.csv"
        return Response(buf.getvalue(), media_type="text/csv",
                        headers={"Content-Disposition": f'attachment; filename="{name}"'})

    @r.get("/admin/subscribers/{sub_id}/consents")
    async def consent_log(sub_id: str, user: dict = Depends(get_current_admin)):
        from bson import ObjectId
        doc = await db.subscribers.find_one({"_id": ObjectId(sub_id)}, {"consents": 1, "email": 1})
        if not doc:
            raise HTTPException(status_code=404, detail="Not found")
        return {"email": doc["email"], "consents": doc.get("consents", [])}

    @r.delete("/admin/subscribers/{sub_id}")
    async def delete_subscriber(sub_id: str, user: dict = Depends(get_current_admin)):
        """For 'delete my data' requests. Removes the person entirely."""
        from bson import ObjectId
        result = await db.subscribers.delete_one({"_id": ObjectId(sub_id)})
        if result.deleted_count == 0:
            raise HTTPException(status_code=404, detail="Not found")
        return {"ok": True}

    return r
