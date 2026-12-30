"""Clover: in-person sales come off the website's stock, and the website's stock is copied to Clover.

Each sync does it in that order: first count Clover's new sales, then write our count to Clover.
Every Clover line is stored once under its own key, so a sale can never be counted twice.
"""
import asyncio
import json
import logging
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Optional

from pymongo.errors import DuplicateKeyError

import sales
import stock
import vault

logger = logging.getLogger(__name__)
OVERLAP_MS = 10 * 60 * 1000  # look back a little so nothing slips between two syncs
PAID_STATES = {"PAID", "PARTIALLY_REFUNDED"}
_running = asyncio.Lock()

_now = lambda: datetime.now(timezone.utc)  # noqa: E731
_ms = lambda d: int(d.timestamp() * 1000)  # noqa: E731


class CloverError(Exception):
    """Message is shown to the owner as is."""


def _call(mid: str, token: str, method: str, path: str, params: Optional[list] = None, body: Optional[dict] = None):
    base = os.environ.get("CLOVER_API_BASE", "https://api.clover.com").rstrip("/")
    url = f"{base}/v3/merchants/{urllib.parse.quote(mid, safe='')}{path}"
    if params:
        url += "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(
        url, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json",
                 "Accept": "application/json", "User-Agent": "morro-api/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            raw = r.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        logger.error("Clover %s %s: %s", method, path, e.code)
        if e.code == 401:
            raise CloverError("Clover didn't accept the token. Check the merchant ID and token, or make a new token.")
        if e.code == 403:
            what = "inventory" if "item" in path else "orders" if "order" in path else "merchant"
            raise CloverError(f"The Clover token isn't allowed to use {what}. Turn on Read and Write for it, "
                              "or check that the Clover plan is Essentials or higher.")
        if e.code == 404:
            raise CloverError("Clover couldn't find that. Check the merchant ID.")
        if e.code == 429:
            raise CloverError("Clover is busy. It will try again in a few minutes.")
        raise CloverError(f"Clover had a problem ({e.code}). It will try again in a few minutes.")
    except Exception as e:  # noqa: BLE001
        logger.error("Clover %s %s: %s", method, path, e)
        raise CloverError("Couldn't reach Clover. It will try again in a few minutes.")


def rows(v) -> list:
    """Clover wraps lists as {"elements": [...]}."""
    return (v.get("elements") or []) if isinstance(v, dict) else (v or [])


async def _creds(db) -> Optional[tuple]:
    conn = await db.connections.find_one({"_id": "clover"})
    if not conn:
        return None
    token = vault.unlock(conn.get("token", ""))
    if not token:
        raise CloverError("The saved Clover token can't be read anymore. Connect Clover again.")
    return conn, lambda *a, **k: asyncio.to_thread(_call, conn["mid"], token, *a, **k)


async def connect(db, mid: str, token: str) -> dict:
    mid, token = mid.strip(), token.strip()
    if not re.fullmatch(r"[A-Za-z0-9]{6,40}", mid) or not re.fullmatch(r"[\x21-\x7e]{10,400}", token):
        raise CloverError("Paste the merchant ID and the API token exactly as Clover shows them.")
    call = lambda *a: asyncio.to_thread(_call, mid, token, *a)  # noqa: E731
    shop = await call("GET", "")
    await call("GET", "/items", [("limit", 1)])
    await call("GET", "/orders", [("limit", 1)])
    old = await db.connections.find_one({"_id": "clover"}) or {}
    now = _now()
    await db.connections.replace_one({"_id": "clover"}, {
        "_id": "clover", "mid": mid, "token": vault.lock(token), "name": shop.get("name", ""),
        "connected_at": now.isoformat(), "since_ms": _ms(now), "cursor_ms": _ms(now),
        "map": old.get("map", {}) if old.get("mid") == mid else {}}, upsert=True)
    return shop


def guess(name: str, products: list) -> Optional[dict]:
    """Match a Clover item like "Archive Hoodie - Large" to a product and size."""
    words = re.findall(r"[a-z0-9]+", (name or "").lower())
    text = f" {' '.join(words)} "
    long = {"small": "s", "medium": "m", "large": "l"}
    for a, b in (("extra extra large", "xxl"), ("2 xl", "xxl"), ("2xl", "xxl"), ("extra large", "xl"), ("x large", "xl"),
                 ("extra small", "xs")):
        text = text.replace(f" {a} ", f" {b} ")
    words = [long.get(w, w) for w in text.split()]
    best = None
    for p in products:
        sizes = [s for s in p.get("sizes") or [] if " ".join(re.findall(r"[a-z0-9]+", s.lower())) in words]
        own = set(re.findall(r"[a-z0-9]+", p["name"].lower())) - {"morro", "the"}
        score = len(own & set(words)) / (len(own) or 1)
        if len(sizes) == 1 and score >= .5 and (not best or score > best[0]):
            best = (score, {"product_id": str(p["_id"]), "size": sizes[0]})
    return best[1] if best else None


async def items(db) -> list:
    got = await _creds(db)
    if not got:
        return []
    conn, call = got
    data = await call("GET", "/items", [("limit", 1000), ("expand", "itemStock")])
    products = await db.products.find({}).to_list(200)
    linked = conn.get("map", {})
    return [{"id": i["id"], "name": i.get("name", ""), "price": (i.get("price") or 0) / 100,
             "stock": (i.get("itemStock") or {}).get("quantity"), "link": linked.get(i["id"]),
             "guess": None if i["id"] in linked else guess(i.get("name", ""), products)}
            for i in rows(data) if not i.get("deleted")]


async def save_links(db, links: dict):
    """links: Clover item id -> {"product_id", "size"} or None."""
    products = {str(p["_id"]): p for p in await db.products.find({}).to_list(200)}
    clean = {}
    for item_id, to in links.items():
        if not re.fullmatch(r"[A-Za-z0-9]{1,40}", item_id) or not to:
            continue
        prod = products.get(str(to.get("product_id")))
        if prod and to.get("size") in (prod.get("sizes") or []):
            clean[item_id] = {"product_id": str(prod["_id"]), "size": to["size"]}
    await db.connections.update_one({"_id": "clover"}, {"$set": {"map": clean}})


async def add_product(db, product_id: str, sale: Optional[dict]) -> int:
    """Make one Clover item per size, already linked, so the owner only has to tap the size."""
    got = await _creds(db)
    prod = await db.products.find_one({"_id": stock.oid(product_id)})
    if not got or not prod:
        raise CloverError("Connect Clover first." if not got else "That product doesn't exist anymore.")
    conn, call = got
    have = {m["size"] for m in conn.get("map", {}).values() if m["product_id"] == str(prod["_id"])}
    price, made = round(sales.apply(prod, sale)["price"] * 100), 0
    for size in prod.get("sizes") or []:
        if size in have:
            continue
        item = await call("POST", "/items", None, {"name": f"{prod['name']} - {size}"[:127], "price": price, "priceType": "FIXED"})
        await db.connections.update_one({"_id": "clover"}, {"$set": {
            f"map.{item['id']}": {"product_id": str(prod["_id"]), "size": size}}})
        made += 1
    return made


def _paid(order: dict) -> bool:
    state = order.get("paymentState")
    if state:
        return state in PAID_STATES
    return any(p.get("result") == "SUCCESS" for p in rows(order.get("payments")))


async def _count_order(db, conn: dict, order: dict):
    made = order.get("clientCreatedTime") or order.get("createdTime") or 0
    if made < conn["since_ms"] or order.get("testMode"):
        return  # sold before Clover was connected: the owner's stock numbers already include it
    paid, at = _paid(order), datetime.fromtimestamp(made / 1000, timezone.utc).isoformat()
    lines = [{"key": f"clover:{order['id']}:{li['id']}", "name": li.get("name") or "Custom amount",
              "amount": (li.get("price") or 0) / 100, "item": (li.get("item") or {}).get("id"),
              "live": paid and not li.get("refunded") and not li.get("exchanged")} for li in rows(order.get("lineItems"))]
    if not lines:
        lines = [{"key": f"clover:{order['id']}", "name": "Custom amount", "amount": (order.get("total") or 0) / 100,
                  "item": None, "live": paid}]
    for li in lines:
        seen = await db.pos_sales.find_one({"key": li["key"]})
        if seen:
            if not li["live"] and seen["status"] in ("counted", "needs_size"):
                was = await db.pos_sales.find_one_and_update(
                    {"_id": seen["_id"], "status": seen["status"]}, {"$set": {"status": "refunded", "updated_at": _now().isoformat()}})
                if was and was["status"] == "counted":
                    await stock.give_back(db, was["product_id"], was["size"], was["qty"])
            continue
        if not li["live"]:
            continue
        to = conn.get("map", {}).get(li["item"] or "")
        doc = {"key": li["key"], "source": "clover", "method": "clover", "qty": 1, "amount": li["amount"], "sold_at": at,
               "clover_name": li["name"][:120], "clover_item": li["item"], "status": "counted" if to else "needs_size",
               **(to or {})}
        try:
            await db.pos_sales.insert_one(doc)
        except DuplicateKeyError:
            continue
        if to:
            await stock.take(db, to["product_id"], to["size"], 1)


async def _copy_stock(db, conn: dict, call) -> int:
    """Write the website's count to every linked Clover item that shows something else."""
    linked = conn.get("map", {})
    if not linked:
        return 0
    data = await call("GET", "/items", [("limit", 1000), ("expand", "itemStock")])
    products = {str(p["_id"]): p for p in await db.products.find({}).to_list(200)}
    changed = 0
    for i in rows(data):
        to = linked.get(i["id"])
        want = stock.left(products.get(to["product_id"]) or {}, to["size"]) if to else None
        if want is None or (i.get("itemStock") or {}).get("quantity") == want:
            continue
        await call("POST", f"/item_stocks/{i['id']}", None, {"quantity": want})
        changed += 1
    return changed


async def sync(db) -> dict:
    """Returns {"ok", "error"}; never raises, so a Clover outage can't affect the shop."""
    async with _running:
        conn = None
        try:
            got = await _creds(db)
            if not got:
                return {"ok": False, "error": "Clover isn't connected."}
            conn, call = got
            started, offset = _ms(_now()), 0
            while True:
                page = rows(await call("GET", "/orders", [
                    ("filter", f"modifiedTime>={conn['cursor_ms'] - OVERLAP_MS}"),
                    ("expand", "lineItems,payments"), ("limit", 100), ("offset", offset)]))
                for order in page:
                    await _count_order(db, conn, order)
                if len(page) < 100:
                    break
                offset += 100
            await db.connections.update_one({"_id": "clover"}, {"$set": {"cursor_ms": started}})
            await _copy_stock(db, conn, call)
            result = {"ok": True, "error": ""}
        except CloverError as e:
            result = {"ok": False, "error": str(e)}
        except Exception:  # noqa: BLE001
            logger.exception("Clover sync")
            result = {"ok": False, "error": "Clover sent something unexpected. It will try again in a few minutes."}
        await db.connections.update_one({"_id": "clover"}, {"$set": {
            "tried_at": _now().isoformat(), "error": result["error"],
            **({"synced_at": _now().isoformat()} if result["ok"] else {})}})
        return result
