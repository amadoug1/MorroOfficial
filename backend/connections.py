"""Studio → Connections: what the shop is plugged into, and where the owner connects texts and Clover."""
import asyncio
import base64
import json
import logging
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from typing import Dict, Optional

import stripe
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

import audience
import clover
import notify
import sms
import vault

logger = logging.getLogger(__name__)
_utc = lambda: datetime.now(timezone.utc)  # noqa: E731


class CloverIn(BaseModel):
    merchant_id: str = Field(max_length=60)
    token: str = Field(max_length=500)


class TextsIn(BaseModel):
    account_sid: str = Field(max_length=60)
    auth_token: str = Field(max_length=100)
    number: str = Field(max_length=30)


class Links(BaseModel):
    links: Dict[str, Optional[dict]]


class AddProduct(BaseModel):
    product_id: str


class TwilioError(Exception):
    """Message is shown to the owner as is."""


def _twilio(sid: str, token: str, method: str, url: str, data: Optional[dict] = None) -> dict:
    auth = base64.b64encode(f"{sid}:{token}".encode()).decode()
    req = urllib.request.Request(url, method=method, data=urllib.parse.urlencode(data).encode() if data else None,
                                 headers={"Authorization": f"Basic {auth}", "User-Agent": "morro-api/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        logger.error("Twilio %s: %s", url.split("?")[0].rsplit("/", 1)[-1], e.code)
        if e.code in (401, 403, 404):
            raise TwilioError("Twilio didn't accept those. Copy the Account SID and Auth Token again from the Twilio home page.")
        raise TwilioError(f"Twilio had a problem ({e.code}). Try again in a few minutes.")
    except Exception as e:  # noqa: BLE001
        logger.error("Twilio: %s", e)
        raise TwilioError("Couldn't reach Twilio. Try again in a few minutes.")


async def _toll_free_status(conn: dict, token: str) -> str:
    base = os.environ.get("TWILIO_MESSAGING_BASE", "https://messaging.twilio.com")
    data = await asyncio.to_thread(_twilio, conn["sid"], token, "GET",
                                   f"{base}/v1/Tollfree/Verifications?TollfreePhoneNumberSid={conn['number_sid']}")
    found = data.get("verifications") or []
    return found[0].get("status", "") if found else "NOT_SUBMITTED"


async def load_texts(db):
    """Hand the saved Twilio keys to sms.py. Runs at startup and after every change."""
    conn = await db.connections.find_one({"_id": "twilio"})
    token = vault.unlock(conn.get("token", "")) if conn else None
    if conn and token:
        sms.use(conn["sid"], token, conn["number"], bool(conn.get("approved")))
    else:
        sms.use()


async def refresh_texts(db, force: bool = False):
    """While a toll-free number waits for approval, ask Twilio now and then whether it's through."""
    conn = await db.connections.find_one({"_id": "twilio"})
    if not conn or conn.get("approved"):
        return
    if not force and conn.get("checked_at", "") > (_utc() - timedelta(minutes=30)).isoformat():
        return
    token = vault.unlock(conn.get("token", ""))
    sets = {"checked_at": _utc().isoformat()}
    try:
        sets["status"] = await _toll_free_status(conn, token or "")
        sets["approved"] = sets["status"] == "TWILIO_APPROVED"
        sets["error"] = ""
    except TwilioError as e:
        sets["error"] = str(e)
    await db.connections.update_one({"_id": "twilio"}, {"$set": sets})
    await load_texts(db)
    if sets.get("approved"):
        n = len(await db.subscribers.distinct("phone", {"sms_status": "pending", "phone": {"$nin": [None, ""]}}))
        await notify.owner_note("Texts are on", [
            "Twilio approved your number.", f"{n} people gave their number. Open Inner Circle and send them the confirmation text. "
            "Once they reply Y, they get your drop texts."], "Open Inner Circle", "/admin?tab=subscribers")


def build_router(db, get_current_admin, get_settings_doc, emails_left) -> APIRouter:
    r = APIRouter(prefix="/api/admin/connections")

    async def view() -> dict:
        tw = await db.connections.find_one({"_id": "twilio"})
        cl = await db.connections.find_one({"_id": "clover"})
        key = stripe.api_key or ""
        numbers = await db.subscribers.distinct("phone", {"sms_status": {"$in": ["pending", "subscribed"]}, "phone": {"$nin": [None, ""]}})
        return {
            "stripe": {"on": bool(key), "test": "_test_" in key},
            "email": {"on": bool(os.environ.get("RESEND_API_KEY")), "left": await emails_left(),
                      "list": await db.subscribers.count_documents({"email_status": "subscribed"})},
            "texts": {"on": sms.enabled(), "saved": bool(tw), "number": (tw or {}).get("number") or os.environ.get("TWILIO_FROM", ""),
                      "status": (tw or {}).get("status", ""), "error": (tw or {}).get("error", ""), "phones": len(numbers),
                      "confirmed": len(await db.subscribers.distinct("phone", {"sms_status": "subscribed"}))},
            "clover": {"on": bool(cl), **{k: (cl or {}).get(k, "") for k in ("name", "mid", "connected_at", "synced_at", "error")},
                       "linked": len((cl or {}).get("map", {})),
                       "needs_size": await db.pos_sales.count_documents({"status": "needs_size"})},
            "usps": {"rates": bool(os.environ.get("USPS_CLIENT_ID")), "labels": False},
        }

    @r.get("")
    async def get(user: dict = Depends(get_current_admin)):
        return await view()

    # ----- Texts -----

    @r.put("/texts")
    async def connect_texts(req: TextsIn, user: dict = Depends(get_current_admin)):
        sid, token, number = req.account_sid.strip(), req.auth_token.strip(), audience.normalize_phone(req.number)
        if not re.fullmatch(r"AC[0-9a-fA-F]{32}", sid) or not re.fullmatch(r"[0-9a-fA-F]{32}", token):
            raise HTTPException(status_code=400, detail="The Account SID starts with AC, and both codes are long. Copy them again from the Twilio home page.")
        if not number:
            raise HTTPException(status_code=400, detail="Enter the US phone number you got from Twilio.")
        base = os.environ.get("TWILIO_API_BASE", "https://api.twilio.com") + f"/2010-04-01/Accounts/{sid}"
        try:
            found = (await asyncio.to_thread(_twilio, sid, token, "GET", f"{base}/IncomingPhoneNumbers.json?" + urllib.parse.urlencode(
                {"PhoneNumber": number}))).get("incoming_phone_numbers") or []
            if not found:
                raise TwilioError("That phone number isn't on this Twilio account.")
            api = os.environ.get("API_URL", "").rstrip("/")
            if api:  # replies (Y, STOP) have to reach us
                await asyncio.to_thread(_twilio, sid, token, "POST", f"{base}/IncomingPhoneNumbers/{found[0]['sid']}.json",
                                        {"SmsUrl": f"{api}/api/sms/inbound", "SmsMethod": "POST"})
            conn = {"sid": sid, "number": number, "number_sid": found[0]["sid"]}
            status = await _toll_free_status(conn, token) if sms.toll_free(number) else "READY"
        except TwilioError as e:
            raise HTTPException(status_code=400, detail=str(e))
        await db.connections.replace_one({"_id": "twilio"}, {
            "_id": "twilio", **conn, "token": vault.lock(token), "status": status, "error": "",
            "approved": status in ("READY", "TWILIO_APPROVED"), "connected_at": _utc().isoformat(), "checked_at": _utc().isoformat()}, upsert=True)
        await load_texts(db)
        return await view()

    @r.post("/texts/check")
    async def check_texts(user: dict = Depends(get_current_admin)):
        await refresh_texts(db, force=True)
        return await view()

    @r.delete("/texts")
    async def disconnect_texts(user: dict = Depends(get_current_admin)):
        await db.connections.delete_one({"_id": "twilio"})
        await load_texts(db)
        return await view()

    # ----- Clover -----

    @r.put("/clover")
    async def connect_clover(req: CloverIn, user: dict = Depends(get_current_admin)):
        try:
            await clover.connect(db, req.merchant_id, req.token)
        except clover.CloverError as e:
            raise HTTPException(status_code=400, detail=str(e))
        return await view()

    @r.delete("/clover")
    async def disconnect_clover(user: dict = Depends(get_current_admin)):
        await db.connections.delete_one({"_id": "clover"})
        return await view()

    @r.post("/clover/sync")
    async def sync_now(user: dict = Depends(get_current_admin)):
        res = await clover.sync(db)
        if not res["ok"]:
            raise HTTPException(status_code=400, detail=res["error"])
        return await view()

    @r.get("/clover/items")
    async def clover_items(user: dict = Depends(get_current_admin)):
        try:
            return {"items": await clover.items(db)}
        except clover.CloverError as e:
            raise HTTPException(status_code=400, detail=str(e))

    @r.put("/clover/items")
    async def link_items(req: Links, user: dict = Depends(get_current_admin)):
        await clover.save_links(db, req.links)
        await clover.sync(db)
        return await view()

    @r.post("/clover/add-product")
    async def add_to_clover(req: AddProduct, user: dict = Depends(get_current_admin)):
        try:
            made = await clover.add_product(db, req.product_id, (await get_settings_doc()).get("sale"))
        except clover.CloverError as e:
            raise HTTPException(status_code=400, detail=str(e))
        await clover.sync(db)
        return {"made": made, **await view()}

    return r
