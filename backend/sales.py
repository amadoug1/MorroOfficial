"""Scheduled sales. A sale never changes a product's own price: the sale price is worked out
each time a product is shown or bought, so prices go back by themselves when the sale ends."""
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional
from zoneinfo import ZoneInfo

from pydantic import BaseModel, Field

SHOP_TZ = ZoneInfo("America/New_York")
MIN_PRICE = 0.50  # the smallest charge Stripe accepts
LOCAL_FMT = "%Y-%m-%dT%H:%M"


class SaleUpdate(BaseModel):
    name: str = Field(max_length=200)
    starts_local: str  # "2026-12-25T00:00", New York time
    ends_local: str
    prices: Dict[str, Optional[float]] = Field(default_factory=dict)  # product id -> sale price
    hero: bool = True
    countdown: bool = True


class SaleError(ValueError):
    """Message is shown to the owner as is."""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse(iso) -> Optional[datetime]:
    try:
        d = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _from_local(value: str, what: str) -> datetime:
    try:
        d = datetime.strptime(str(value)[:16], LOCAL_FMT)
        return d.replace(tzinfo=SHOP_TZ).astimezone(timezone.utc)
    except (ValueError, OverflowError):
        raise SaleError(f"Pick when the sale {what}.")


def status(sale: Optional[dict], now: Optional[datetime] = None) -> str:
    """none | scheduled | live | ended"""
    if not sale:
        return "none"
    now = now or _now()
    start, end = _parse(sale.get("starts_at")), _parse(sale.get("ends_at"))
    if not sale.get("enabled") or not start or not end or now >= end:
        return "ended"
    return "live" if now >= start else "scheduled"


def is_live(sale: Optional[dict], now: Optional[datetime] = None) -> bool:
    return status(sale, now) == "live"


def sale_price(prod: dict, sale: Optional[dict], now: Optional[datetime] = None) -> Optional[float]:
    """The sale price for this product right now, or None when it isn't on sale."""
    if not is_live(sale, now):
        return None
    price = (sale.get("prices") or {}).get(str(prod.get("_id") or prod.get("id")))
    if not isinstance(price, (int, float)) or not MIN_PRICE <= price < (prod.get("price") or 0):
        return None
    return round(float(price), 2)


def percent_off(price: float, regular: float) -> int:
    """Whole percent off, worked out in cents and rounded down so it never overstates."""
    p, r = round(price * 100), round(regular * 100)
    return (r - p) * 100 // r


def apply(prod: dict, sale: Optional[dict], now: Optional[datetime] = None) -> dict:
    """A copy of the product as shoppers see it: `price` is what they pay, `compare_at` the regular price."""
    out = {k: v for k, v in prod.items() if k != "compare_at"}
    price = sale_price(prod, sale, now)
    if price is not None:
        out["compare_at"], out["price"] = prod["price"], price
    return out


def build(req: SaleUpdate, products: List[dict], previous: Optional[dict] = None) -> dict:
    """Check what the owner typed and turn it into the stored sale."""
    name = " ".join(req.name.split())[:40]
    if not name:
        raise SaleError("Give the sale a name, like 3 DAY SALE.")
    start, end = _from_local(req.starts_local, "starts"), _from_local(req.ends_local, "ends")
    if end.astimezone(SHOP_TZ).minute == 59:
        end += timedelta(seconds=59)  # "11:59 PM" means the whole last minute
    if end <= start:
        raise SaleError("The end has to be after the start.")
    if end <= _now():
        raise SaleError("That end time has already passed.")
    by_id = {str(p["_id"]): p for p in products}
    prices = {}
    for pid, value in req.prices.items():
        prod = by_id.get(pid)
        if value is None or not prod:
            continue
        value = round(float(value), 2)
        if not value >= MIN_PRICE:
            raise SaleError(f"The sale price for {prod['name']} is too low.")
        if value >= prod["price"]:
            raise SaleError(f"The sale price for {prod['name']} has to be under its regular price, ${prod['price']:.2f}.")
        prices[pid] = value
    if not prices:
        raise SaleError("Put a sale price on at least one product.")
    sale = {"name": name, "starts_at": start.isoformat(), "ends_at": end.isoformat(), "prices": prices,
            "hero": req.hero, "countdown": req.countdown, "enabled": True, "updated_at": _now().isoformat()}
    # Editing a sale that's scheduled or running keeps its id, so its order count carries on.
    same = previous and status(previous) in ("scheduled", "live")
    sale["id"] = previous["id"] if same and previous.get("id") else _now().strftime("%Y%m%d%H%M%S%f")
    return sale


def admin_view(sale: Optional[dict]) -> Optional[dict]:
    """The sale for Studio, with its times in New York time for the date fields."""
    if not sale:
        return None
    out = {**sale, "status": status(sale)}
    for key, local in (("starts_at", "starts_local"), ("ends_at", "ends_local")):
        d = _parse(sale.get(key))
        out[local] = d.astimezone(SHOP_TZ).strftime(LOCAL_FMT) if d else ""
    return out


def public_view(sale: Optional[dict], products: List[dict]) -> Optional[dict]:
    """What shoppers' browsers get while a sale is live. An upcoming sale is never revealed."""
    now = _now()
    if not is_live(sale, now):
        return None
    on_sale = [p for p in (apply(p, sale, now) for p in products if not p.get("hidden")) if p.get("compare_at")]
    if not on_sale:
        return None
    ready = [p for p in on_sale if not p.get("sold_out")] or on_sale
    top = max(ready, key=lambda p: (p["compare_at"] - p["price"]) / p["compare_at"])
    images = top.get("images") or []
    return {
        "id": sale.get("id", ""), "rev": sale.get("updated_at", ""), "name": sale["name"],
        "starts_at": sale["starts_at"], "ends_at": sale["ends_at"], "now": now.isoformat(),
        "hero": bool(sale.get("hero")), "countdown": bool(sale.get("countdown")),
        "same_price": len({(p["price"], p["compare_at"]) for p in ready}) == 1, "count": len(ready),
        "max_percent": percent_off(top["price"], top["compare_at"]),
        "product": {"slug": top["slug"], "name": top["name"], "price": top["price"],
                    "compare_at": top["compare_at"], "images": images[1:4] or images[:1]},
    }


def price_until(sale: Optional[dict]) -> Optional[str]:
    """When prices in a checkout started now stop being valid."""
    return sale["ends_at"] if is_live(sale) else None


def checkout_expiry(until: Optional[str]) -> dict:
    """Stripe keeps a checkout open 24 hours. During a sale, close it soon after the sale ends
    (Stripe's shortest is 30 minutes) so sale prices can't be paid the next day."""
    end = _parse(until) if until else None
    if not end:
        return {}
    now = _now()
    at = max(end, now + timedelta(minutes=31))
    return {"expires_at": int(at.timestamp())} if at < now + timedelta(hours=23, minutes=50) else {}
