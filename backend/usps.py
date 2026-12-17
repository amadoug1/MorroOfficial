"""USPS Web Tools v3: live postage quotes for checkout."""
import asyncio
import json
import logging
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, timedelta

logger = logging.getLogger(__name__)

BASE = os.environ.get("USPS_API_BASE", "https://apis.usps.com")
ORIGIN_ZIP = os.environ.get("USPS_ORIGIN_ZIP", "19111")

# Checkout choice -> USPS mail class and the rate indicator its single-piece price uses.
SERVICES = {
    "standard": ("USPS_GROUND_ADVANTAGE", "SP"),
    "priority": ("PRIORITY_MAIL", "SP"),
    "express": ("PRIORITY_MAIL_EXPRESS", "PA"),
}

HOODIE_LB = 2.0  # one hoodie packed in a poly mailer, rounded up

_token = {"value": None, "expires": 0.0}
_quotes: dict = {}
_QUOTE_TTL = 3600


def configured() -> bool:
    return bool(os.environ.get("USPS_CLIENT_ID") and os.environ.get("USPS_CLIENT_SECRET"))


def _request(path: str, body: bytes, headers: dict, timeout: float = 8) -> dict:
    req = urllib.request.Request(BASE + path, body, headers)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def _get_token() -> str:
    if _token["value"] and _token["expires"] > time.time() + 60:
        return _token["value"]
    body = urllib.parse.urlencode({
        "grant_type": "client_credentials",
        "client_id": os.environ["USPS_CLIENT_ID"],
        "client_secret": os.environ["USPS_CLIENT_SECRET"],
    }).encode()
    data = _request("/oauth2/v3/token", body, {"Content-Type": "application/x-www-form-urlencoded"})
    _token["value"] = data["access_token"]
    _token["expires"] = time.time() + int(data.get("expires_in", 3600))
    return _token["value"]


def package_for(qty: int) -> dict:
    """Weight and size of the mailer for this many hoodies."""
    qty = max(1, int(qty))
    if qty == 1:
        dims = (12, 10, 3)
    elif qty == 2:
        dims = (12, 10, 6)
    else:
        dims = (15, 12, min(3 * qty, 18))
    return {"weight": round(HOODIE_LB * qty, 2), "length": dims[0], "width": dims[1], "height": dims[2]}


def _price(dest_zip: str, service: str, pkg: dict) -> float:
    mail_class, indicator = SERVICES[service]
    body = {
        "originZIPCode": ORIGIN_ZIP, "destinationZIPCode": dest_zip,
        **pkg,
        "mailClass": mail_class, "processingCategory": "MACHINABLE",
        "rateIndicator": indicator, "destinationEntryFacilityType": "NONE",
        "priceType": "COMMERCIAL",
        "mailingDate": (date.today() + timedelta(days=1)).isoformat(),
    }
    data = _request("/prices/v3/base-rates/search", json.dumps(body).encode(),
                    {"Content-Type": "application/json", "Authorization": f"Bearer {_get_token()}"})
    return round(float(data["totalBasePrice"]), 2)


def _quote_sync(dest_zip: str, qty: int) -> dict:
    pkg = package_for(qty)
    out = {}
    for service in SERVICES:
        try:
            out[service] = _price(dest_zip, service, pkg)
        except urllib.error.HTTPError as e:
            if e.code == 401:  # token went stale early; one fresh try
                _token["value"] = None
                out[service] = _price(dest_zip, service, pkg)
            else:
                logger.warning("USPS %s quote to %s failed: %s %s", service, dest_zip, e.code, e.read()[:200])
    return out


async def quote(dest_zip: str, qty: int) -> dict:
    """{'standard': 13.42, 'priority': 17.22, 'express': 66.29}; empty when USPS can't be reached."""
    zip5 = "".join(c for c in str(dest_zip) if c.isdigit())[:5]
    if len(zip5) != 5 or not configured():
        return {}
    key = (zip5, int(qty), date.today().isoformat())
    hit = _quotes.get(key)
    if hit and hit[0] > time.time():
        return hit[1]
    try:
        result = await asyncio.to_thread(_quote_sync, zip5, qty)
    except Exception as e:  # noqa: BLE001 — checkout falls back to the flat prices
        logger.error("USPS quote failed: %s", e)
        return {}
    if result:
        _quotes[key] = (time.time() + _QUOTE_TTL, result)
    return result


def service_for(name: str) -> str:
    """Which USPS service a checkout choice name stands for."""
    n = (name or "").lower()
    if "express" in n:
        return "express"
    if "priority" in n:
        return "priority"
    return "standard"
