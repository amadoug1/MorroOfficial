"""Studio → Sell in person: sales made face to face, tapped in by hand or pulled from Clover."""
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

import sales
import stock

METHODS = {"cash", "clover", "other"}
_now = lambda: datetime.now(timezone.utc)  # noqa: E731


class SaleIn(BaseModel):
    product_id: str
    size: str
    qty: int = Field(1, ge=1, le=20)
    method: str = "cash"
    price: Optional[float] = Field(None, ge=0, le=10000)  # each; empty = today's price
    tap: str = Field(min_length=8, max_length=60)  # one id per tap, so a double tap counts once


class Assign(BaseModel):
    product_id: str
    size: str
    remember: bool = True


def build_router(db, get_current_admin, get_settings_doc) -> APIRouter:
    r = APIRouter(prefix="/api/admin/in-person")

    def out(s: dict, names: dict) -> dict:
        return {"id": str(s["_id"]), "name": names.get(s.get("product_id")) or s.get("name") or s.get("clover_name", ""),
                **{k: s.get(k) for k in ("size", "qty", "amount", "method", "source", "status", "sold_at", "clover_name")},
                "can_link": bool(s.get("clover_item"))}

    async def product(pid: str, size: str) -> dict:
        prod = await db.products.find_one({"_id": stock.oid(pid)})
        if not prod or size not in (prod.get("sizes") or []):
            raise HTTPException(status_code=404, detail="Pick a product and size.")
        return prod

    @r.get("")
    async def overview(user: dict = Depends(get_current_admin)):
        products = await db.products.find({}).sort("sort_order", 1).to_list(200)
        sale = (await get_settings_doc()).get("sale")
        names = {str(p["_id"]): p["name"] for p in products}
        docs = await db.pos_sales.find({"status": {"$ne": "ignored"}}).sort("sold_at", -1).to_list(60)
        waiting = await db.pos_sales.find({"status": "needs_size"}).sort("sold_at", -1).to_list(50)
        midnight = _now().astimezone(sales.SHOP_TZ).replace(hour=0, minute=0, second=0, microsecond=0)

        async def total(since):
            rows = await db.pos_sales.aggregate([
                {"$match": {"status": {"$in": ["counted", "needs_size"]}, "sold_at": {"$gte": since.astimezone(timezone.utc).isoformat()}}},
                {"$group": {"_id": None, "sales": {"$sum": "$amount"}, "items": {"$sum": "$qty"}}}]).to_list(1)
            return {"sales": round(rows[0]["sales"], 2), "items": rows[0]["items"]} if rows else {"sales": 0, "items": 0}

        return {
            "products": [{"id": str(p["_id"]), "name": p["name"], "price": sales.apply(p, sale)["price"],
                          "image": (p.get("images") or [""])[0], "sold_out": bool(p.get("sold_out")),
                          "sizes": [{"size": s, "left": stock.left(p, s)} for s in p.get("sizes") or []]} for p in products],
            "today": await total(midnight), "month": await total(_now() - timedelta(days=30)),
            "sales": [out(d, names) for d in docs if d["status"] != "needs_size"][:30],
            "waiting": [out(d, names) for d in waiting],
            "clover": bool(await db.connections.find_one({"_id": "clover"}, {"_id": 1})),
        }

    @r.post("")
    async def record(req: SaleIn, user: dict = Depends(get_current_admin)):
        if req.method not in METHODS:
            raise HTTPException(status_code=400, detail="Pick how they paid.")
        if req.method == "clover" and await db.connections.find_one({"_id": "clover"}, {"_id": 1}):
            raise HTTPException(status_code=400, detail="Clover is connected, so its sales come in by themselves. Recording it here would count it twice.")
        prod = await product(req.product_id, req.size)
        each = req.price if req.price is not None else sales.apply(prod, (await get_settings_doc()).get("sale"))["price"]
        doc = {"key": f"tap:{req.tap}", "source": "studio", "method": req.method, "product_id": str(prod["_id"]),
               "name": prod["name"], "size": req.size, "qty": req.qty, "amount": round(each * req.qty, 2),
               "sold_at": _now().isoformat(), "status": "counting"}
        try:
            res = await db.pos_sales.insert_one(doc)
        except DuplicateKeyError:
            return {"ok": True, "left": stock.left(prod, req.size)}
        n = stock.left(prod, req.size)
        if n is not None and not await stock.take(db, prod["_id"], req.size, req.qty, strict=True):
            await db.pos_sales.delete_one({"_id": res.inserted_id})
            fresh = stock.left(await db.products.find_one({"_id": prod["_id"]}), req.size)
            raise HTTPException(status_code=400, detail=f"Only {fresh} left in {req.size}." if fresh else f"{req.size} is sold out.")
        await db.pos_sales.update_one({"_id": res.inserted_id}, {"$set": {"status": "counted"}})
        return {"ok": True, "id": str(res.inserted_id), "left": stock.left(await db.products.find_one({"_id": prod["_id"]}), req.size)}

    @r.post("/{sale_id}/undo")
    async def undo(sale_id: str, user: dict = Depends(get_current_admin)):
        s = await db.pos_sales.find_one_and_update(
            {"_id": stock.oid(sale_id), "source": "studio", "status": "counted"}, {"$set": {"status": "undone"}})
        if not s:
            raise HTTPException(status_code=400, detail="That sale can't be undone here. Refund Clover sales in Clover.")
        await stock.give_back(db, s["product_id"], s["size"], s["qty"])
        return {"ok": True}

    @r.post("/{sale_id}/assign")
    async def assign(sale_id: str, req: Assign, user: dict = Depends(get_current_admin)):
        prod = await product(req.product_id, req.size)
        to = {"product_id": str(prod["_id"]), "size": req.size}
        s = await db.pos_sales.find_one_and_update({"_id": stock.oid(sale_id), "status": "needs_size"},
                                                   {"$set": {**to, "status": "counted"}})
        if not s:
            raise HTTPException(status_code=400, detail="That sale was already sorted.")
        await stock.take(db, to["product_id"], to["size"], s["qty"])
        if req.remember and s.get("clover_item"):
            await db.connections.update_one({"_id": "clover"}, {"$set": {f"map.{s['clover_item']}": to}})
        return {"ok": True}

    @r.post("/{sale_id}/ignore")
    async def ignore(sale_id: str, user: dict = Depends(get_current_admin)):
        await db.pos_sales.update_one({"_id": stock.oid(sale_id), "status": "needs_size"}, {"$set": {"status": "ignored"}})
        return {"ok": True}

    return r
