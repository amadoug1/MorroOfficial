"""The one place product stock changes. The website's count is the master count: online orders,
in-person sales and Clover all go through here."""
from typing import Optional

from bson import ObjectId


def oid(v) -> Optional[ObjectId]:
    try:
        return ObjectId(v)
    except Exception:  # noqa: BLE001
        return None


def is_number(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def tracked(prod: dict) -> bool:
    return bool(prod.get("stock"))


def left(prod: dict, size: str) -> Optional[int]:
    """How many are left, or None when this size isn't being counted."""
    n = (prod.get("stock") or {}).get(size)
    return max(0, int(n)) if is_number(n) else None


def total(prod: dict) -> Optional[int]:
    return sum(left(prod, s) or 0 for s in prod.get("sizes") or prod["stock"]) if tracked(prod) else None


async def take(db, product_id, size: str, qty: int, *, strict: bool = False) -> bool:
    """Count `qty` out. strict = only when that many are left (someone is standing at the table).
    Otherwise the sale already happened, so it counts down to zero at the lowest."""
    pid, key = oid(product_id), f"stock.{size}"
    if not pid:
        return False
    if strict:
        res = await db.products.update_one({"_id": pid, key: {"$gte": qty}}, {"$inc": {key: -qty}})
        if not res.modified_count:
            return False
    else:
        await db.products.update_one({"_id": pid, key: {"$type": "number"}},
                                     [{"$set": {key: {"$max": [0, {"$subtract": [f"${key}", qty]}]}}}])
    prod = await db.products.find_one({"_id": pid}, {"stock": 1, "sizes": 1, "sold_out": 1})
    if prod and tracked(prod) and total(prod) == 0 and not prod.get("sold_out"):
        await db.products.update_one({"_id": pid}, {"$set": {"sold_out": True, "sold_out_auto": True}})
    return True


async def give_back(db, product_id, size: str, qty: int):
    pid, key = oid(product_id), f"stock.{size}"
    if not pid:
        return
    await db.products.update_one({"_id": pid, key: {"$type": "number"}}, {"$inc": {key: qty}})
    # Only undo a SOLD OUT that the counter switched on, never one the owner chose.
    await db.products.update_one({"_id": pid, "sold_out_auto": True, key: {"$gt": 0}},
                                 {"$set": {"sold_out": False}, "$unset": {"sold_out_auto": ""}})
