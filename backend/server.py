from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

import asyncio
import hashlib
import os
import logging
import bcrypt
import jwt
import stripe
from contextlib import suppress
from datetime import datetime, timezone, timedelta
from typing import List, Optional
from pydantic import BaseModel, Field, ConfigDict, BeforeValidator, EmailStr
from typing_extensions import Annotated
from fastapi import FastAPI, APIRouter, HTTPException, Depends, Request, Response, Query
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient

import audience
import notify
import studio

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

stripe.api_key = os.environ.get("STRIPE_SECRET_KEY", "")
STRIPE_WEBHOOK_SECRET = os.environ.get("STRIPE_WEBHOOK_SECRET", "")
JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"
DROP_PASS_HOURS = 24

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

app = FastAPI()
api_router = APIRouter(prefix="/api")

PyObjectId = Annotated[str, BeforeValidator(str)]


class BaseDocument(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")
    id: PyObjectId = Field(alias="_id")

    @classmethod
    def from_mongo(cls, doc: dict):
        doc = dict(doc)
        doc["_id"] = str(doc["_id"])
        return cls(**doc)

    def to_mongo(self) -> dict:
        doc = self.model_dump(exclude={"id"})
        return doc


# ---------- Models ----------

class ProductVariant(BaseModel):
    color: str
    color_hex: str = "#181818"
    sizes: List[str] = Field(default_factory=lambda: ["S", "M", "L", "XL"])
    stock: dict = Field(default_factory=dict)


class Product(BaseDocument):
    slug: str
    name: str
    category: str
    price: float
    description: str = ""
    details: List[str] = Field(default_factory=list)
    images: List[str] = Field(default_factory=list)
    colors: List[str] = Field(default_factory=list)
    color_hexes: List[str] = Field(default_factory=list)
    sizes: List[str] = Field(default_factory=lambda: ["S", "M", "L", "XL"])
    collections: List[str] = Field(default_factory=list)
    sold_out: bool = False
    hidden: bool = False
    stock: dict = Field(default_factory=dict)  # {"S": 4, "M": 0}; empty = not tracked
    sort_order: int = 0
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class ProductCreate(BaseModel):
    name: str
    category: str
    price: float
    description: str = ""
    details: List[str] = Field(default_factory=list)
    images: List[str] = Field(default_factory=list)
    colors: List[str] = Field(default_factory=list)
    color_hexes: List[str] = Field(default_factory=list)
    sizes: List[str] = Field(default_factory=lambda: ["S", "M", "L", "XL"])
    collections: List[str] = Field(default_factory=list)
    sold_out: bool = False
    hidden: bool = False
    stock: dict = Field(default_factory=dict)


class CartLine(BaseModel):
    product_id: str
    name: str
    price: float
    color: str
    size: str
    qty: int = Field(ge=1, le=10)
    image: str


class CheckoutRequest(BaseModel):
    items: List[CartLine]
    origin_url: str


class SettingsUpdate(BaseModel):
    drop_mode: Optional[bool] = None
    drop_label: Optional[str] = None
    drop_at: Optional[str] = None
    drop_display_date: Optional[str] = None
    drop_password: Optional[str] = None
    announcement_text: Optional[str] = None
    shipping_fee: Optional[float] = None
    wild_images: Optional[List[str]] = None
    teasers: Optional[List[dict]] = None
    popup: Optional[dict] = None
    content: Optional[dict] = None


class ProductOrder(BaseModel):
    ids: List[str]


class UnlockRequest(BaseModel):
    password: str


DEFAULT_SETTINGS = {
    "drop_mode": False,
    "drop_label": "DROP 01",
    "drop_at": "",
    "drop_display_date": "FRI 05 DEC / 7:00 PM EST",
    "drop_password": "",
    "announcement_text": "DROP 01 — OUT NOW · JOIN THE LIST FOR DROP 02",
    "shipping_fee": None,
    "wild_images": ["", "", ""],
    "teasers": [
        {"number": "001", "label": "SOON", "image": "/brand/hoodie-01-flatlay.jpg"},
        {"number": "002", "label": "CLASSIFIED", "image": ""},
        {"number": "003", "label": "CLASSIFIED", "image": ""},
        {"number": "004", "label": "CLASSIFIED", "image": ""},
    ],
    # The "Inner circle" signup sheet. Every field is editable in Studio → Subscribers.
    "popup": {
        "enabled": True,
        "delay_seconds": 12,
        "headline": "JOIN THE INNER CIRCLE",
        "body": "Shop every drop before the public. Early access, drop dates and restocks — nothing else.",
        "button": "GET EARLY ACCESS",
        "image": "/brand/hoodie-02-front.jpg",
    },
    # Homepage / about copy and photos. Empty values fall back to the built-in text on the site.
    "content": {},
}


class ContactRequest(BaseModel):
    name: str
    email: EmailStr
    subject: str = "General"
    message: str


class LoginRequest(BaseModel):
    email: str
    password: str


# ---------- Auth ----------

def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))


def create_access_token(user_id: str, email: str, role: str) -> str:
    payload = {"sub": user_id, "email": email, "role": role,
               "exp": datetime.now(timezone.utc) + timedelta(hours=12), "type": "access"}
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def _request_token(request: Request) -> Optional[str]:
    token = request.cookies.get("access_token")
    if not token:
        auth_header = request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            token = auth_header[7:]
    return token or None


async def admin_from_request(request: Request) -> Optional[dict]:
    """Return the admin user for this request, or None. Never raises."""
    token = _request_token(request)
    if not token:
        return None
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.InvalidTokenError:
        return None
    if payload.get("type") != "access":
        return None
    user = await db.users.find_one({"email": payload.get("email")}, {"_id": 0, "password_hash": 0})
    if not user or user.get("role") != "admin":
        return None
    return user


async def get_current_admin(request: Request) -> dict:
    user = await admin_from_request(request)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return user


def _password_version(password: str) -> str:
    # Passes are tied to the password they were issued for, so changing it revokes them.
    return hashlib.sha256((password or "").encode()).hexdigest()[:16]


def create_drop_pass(password: str) -> str:
    payload = {"type": "drop", "pv": _password_version(password),
               "exp": datetime.now(timezone.utc) + timedelta(hours=DROP_PASS_HOURS)}
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def has_drop_pass(request: Request, settings_doc: dict) -> bool:
    password = settings_doc.get("drop_password")
    if not password:
        return False
    for token in (request.cookies.get("drop_pass"), request.headers.get("X-Drop-Pass")):
        if not token:
            continue
        try:
            payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        except jwt.InvalidTokenError:
            continue
        if payload.get("type") == "drop" and payload.get("pv") == _password_version(password):
            return True
    return False


async def site_access(request: Request, settings_doc: dict) -> Optional[str]:
    """Who may see the store while Drop Mode is live: 'admin', 'unlocked', or None."""
    if await admin_from_request(request):
        return "admin"
    if has_drop_pass(request, settings_doc):
        return "unlocked"
    return None


async def require_site_open(request: Request) -> None:
    """Block store data for the public while Drop Mode is live."""
    doc = await get_settings_doc()
    if drop_is_live(doc) and not await site_access(request, doc):
        raise HTTPException(status_code=403, detail="Drop Mode is live")


async def seed_admin():
    admin_email = os.environ.get("ADMIN_EMAIL")
    existing = await db.users.find_one({"email": admin_email})
    if existing is None:
        await db.users.insert_one({
            "email": admin_email,
            "password_hash": hash_password(os.environ.get("ADMIN_PASSWORD")),
            "name": "MORRO Admin", "role": "admin",
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
        logger.info("Admin seeded: %s", admin_email)


@api_router.post("/auth/login")
async def login(req: LoginRequest, response: Response):
    email = req.email.lower().strip()
    user = await db.users.find_one({"email": email})
    if not user or not verify_password(req.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    token = create_access_token(str(user["_id"]), email, user.get("role", "admin"))
    response.set_cookie(key="access_token", value=token, httponly=True, secure=True,
                        samesite="none", max_age=43200, path="/")
    return {"email": email, "name": user.get("name", ""), "role": user.get("role", "admin"), "token": token}


@api_router.post("/auth/logout")
async def logout(response: Response):
    response.delete_cookie("access_token", path="/", secure=True, samesite="none")
    return {"ok": True}


@api_router.get("/auth/me")
async def me(user: dict = Depends(get_current_admin)):
    return user


# ---------- Products ----------

def product_public(doc: dict) -> dict:
    doc["id"] = str(doc.pop("_id"))
    return doc


def clean_product(p: "ProductCreate") -> dict:
    doc = p.model_dump()
    stock = {}
    for size, qty in (doc.get("stock") or {}).items():
        if size in doc.get("sizes", []) and qty not in (None, ""):
            try:
                stock[size] = max(0, int(qty))
            except (TypeError, ValueError):
                continue
    doc["stock"] = stock
    return doc


@api_router.get("/products")
async def list_products(
    category: Optional[str] = None,
    collection: Optional[str] = None,
    q: Optional[str] = None,
    include_all: bool = False,
    _open: None = Depends(require_site_open),
):
    query = {}
    if category:
        query["category"] = category
    if collection:
        query["collections"] = collection
    if q:
        query["name"] = {"$regex": q, "$options": "i"}
    if not include_all:
        query["hidden"] = {"$ne": True}
    cursor = db.products.find(query).sort([("sort_order", 1), ("created_at", 1)])
    docs = await cursor.to_list(200)
    return [product_public(d) for d in docs]


@api_router.get("/products/{slug}")
async def get_product(slug: str, _open: None = Depends(require_site_open)):
    doc = await db.products.find_one({"slug": slug})
    if not doc:
        raise HTTPException(status_code=404, detail="Product not found")
    return product_public(doc)


@api_router.post("/products")
async def create_product(p: ProductCreate, user: dict = Depends(get_current_admin)):
    import re as _re
    base = _re.sub(r"[^a-z0-9]+", "-", p.name.lower()).strip("-") or "product"
    slug, n = base, 2
    while await db.products.find_one({"slug": slug}, {"_id": 1}):
        slug, n = f"{base}-{n}", n + 1
    doc = clean_product(p)
    doc["slug"] = slug
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    count = await db.products.count_documents({})
    doc["sort_order"] = count + 1
    result = await db.products.insert_one(doc)
    doc["_id"] = result.inserted_id
    return product_public(doc)


@api_router.put("/products/{product_id}")
async def update_product(product_id: str, p: ProductCreate, user: dict = Depends(get_current_admin)):
    from bson import ObjectId
    result = await db.products.update_one({"_id": ObjectId(product_id)}, {"$set": clean_product(p)})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Product not found")
    doc = await db.products.find_one({"_id": ObjectId(product_id)})
    return product_public(doc)


@api_router.delete("/products/{product_id}")
async def delete_product(product_id: str, user: dict = Depends(get_current_admin)):
    from bson import ObjectId
    result = await db.products.delete_one({"_id": ObjectId(product_id)})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Product not found")
    return {"ok": True}


# ---------- Settings / Drop Mode ----------

async def get_settings_doc() -> dict:
    doc = await db.settings.find_one({"key": "site"})
    if not doc:
        doc = {"key": "site", **DEFAULT_SETTINGS}
        await db.settings.insert_one(doc)
    # Settings added after launch fall back to their defaults until the owner saves them.
    for k, v in DEFAULT_SETTINGS.items():
        doc.setdefault(k, v)
    if not isinstance(doc.get("content"), dict):
        doc["content"] = {}
    if isinstance(doc.get("popup"), dict):
        doc["popup"] = {**DEFAULT_SETTINGS["popup"], **doc["popup"]}
    return doc


def drop_is_live(doc: dict) -> bool:
    """Drop Mode is live when switched on and the drop time (if set) hasn't passed."""
    if not doc.get("drop_mode"):
        return False
    drop_at = doc.get("drop_at")
    if drop_at:
        try:
            if datetime.fromisoformat(drop_at.replace("Z", "+00:00")) <= datetime.now(timezone.utc):
                return False
        except (ValueError, TypeError):
            pass
    return True


def settings_admin(doc: dict) -> dict:
    s = {k: v for k, v in doc.items() if k not in ("_id", "key")}
    s["drop_live"] = drop_is_live(doc)
    return s


@api_router.get("/settings")
async def get_settings(request: Request):
    doc = await get_settings_doc()
    public = {k: v for k, v in doc.items() if k not in ("_id", "key", "drop_password")}
    public["drop_mode"] = drop_is_live(doc)
    public["access"] = await site_access(request, doc)
    return public


@api_router.get("/admin/settings")
async def get_admin_settings(user: dict = Depends(get_current_admin)):
    return settings_admin(await get_settings_doc())


@api_router.put("/settings")
async def update_settings(payload: SettingsUpdate, user: dict = Depends(get_current_admin)):
    update = payload.model_dump(exclude_unset=True)
    await get_settings_doc()
    if update:
        await db.settings.update_one({"key": "site"}, {"$set": update}, upsert=True)
    return settings_admin(await get_settings_doc())


@api_router.post("/drop-mode/unlock")
async def unlock_drop(req: UnlockRequest, response: Response):
    doc = await get_settings_doc()
    if not req.password or req.password != doc.get("drop_password"):
        raise HTTPException(status_code=401, detail="Wrong password")
    token = create_drop_pass(doc.get("drop_password"))
    response.set_cookie(key="drop_pass", value=token, httponly=True, secure=True,
                        samesite="none", max_age=DROP_PASS_HOURS * 3600, path="/")
    return {"ok": True, "token": token}


@api_router.post("/contact")
async def contact(req: ContactRequest):
    msg = {**req.model_dump(), "read": False, "created_at": datetime.now(timezone.utc).isoformat()}
    await db.contact_messages.insert_one(dict(msg))
    await notify.contact_received(msg)
    return {"ok": True}


# ---------- Orders / Stripe Checkout ----------

def safe_origin(origin: str) -> str:
    """Only send shoppers back to our own site after payment."""
    allowed = [o.strip().rstrip("/") for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip() and o.strip() != "*"]
    origin = (origin or "").rstrip("/")
    if origin in allowed:
        return origin
    return os.environ.get("SITE_URL", allowed[0] if allowed else origin).rstrip("/")


async def next_order_number() -> str:
    doc = await db.counters.find_one_and_update(
        {"_id": "order_number"}, {"$inc": {"seq": 1}}, upsert=True, return_document=True)
    return f"MR-{1000 + doc['seq']}"


def _get(obj, key, default=None):
    if obj is None:
        return default
    try:
        val = obj[key]
    except (KeyError, TypeError, IndexError):
        val = getattr(obj, key, default)
    return default if val is None else val


def _plain(obj):
    if obj is None:
        return {}
    return obj.to_dict() if hasattr(obj, "to_dict") else dict(obj)


async def finalize_order(session) -> Optional[dict]:
    """Mark the order paid, store who bought it and where it ships, and send the emails once."""
    details = _get(session, "customer_details", {})
    shipping = _get(_get(session, "collected_information", {}), "shipping_details") or _get(session, "shipping_details")
    update = {
        "status": "paid", "payment_status": "paid",
        "fulfillment_status": "unfulfilled",
        "stripe_payment_intent_id": _get(session, "payment_intent"),
        "customer_email": _get(details, "email", ""),
        "customer_name": _get(details, "name", ""),
        "customer_phone": _get(details, "phone", ""),
        "amount": (_get(session, "amount_total", 0) or 0) / 100 or None,
        "paid_at": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    if shipping:
        update["shipping"] = {"name": _get(shipping, "name", ""), "address": _plain(_get(shipping, "address"))}
    pi_id = update.get("stripe_payment_intent_id")
    if isinstance(pi_id, str):
        try:  # card brand and last 4 for the receipt; skipped quietly if Stripe can't be reached
            pi = await asyncio.to_thread(stripe.PaymentIntent.retrieve, pi_id, expand=["latest_charge"])
            card = _get(_get(_get(pi, "latest_charge", {}), "payment_method_details", {}), "card", {})
            if _get(card, "last4"):
                update["payment_method"] = {"brand": _get(card, "brand", ""), "last4": _get(card, "last4")}
        except Exception:  # noqa: BLE001
            pass
    update = {k: v for k, v in update.items() if v is not None}
    sid = _get(session, "id")
    await db.orders.update_one({"session_id": sid}, {"$set": update})
    # Claim the email send atomically so the webhook and the success page never both send.
    order = await db.orders.find_one_and_update(
        {"session_id": sid, "emails_sent": {"$ne": True}}, {"$set": {"emails_sent": True}}, return_document=True)
    if order:
        await take_stock(order)
        await notify.order_paid(order)
        opted_in = _get(_get(session, "consent", {}), "promotions") == "opt_in"
        try:
            await audience.record_buyer(db, order, opted_in)
        except Exception as e:  # noqa: BLE001 — the list must never block an order
            logger.error("Could not add buyer to the list: %s", e)
    return await db.orders.find_one({"session_id": sid})


async def take_stock(order: dict):
    """Count paid items out of stock. Sizes that hit zero sell out on their own."""
    from bson import ObjectId
    for i in order.get("items", []):
        try:
            pid = ObjectId(i.get("product_id"))
        except Exception:
            continue
        key = f"stock.{i.get('size')}"
        await db.products.update_one({"_id": pid, key: {"$type": "number"}}, {"$inc": {key: -int(i.get("qty", 1))}})
        prod = await db.products.find_one({"_id": pid}, {"stock": 1, "sizes": 1})
        stock = (prod or {}).get("stock") or {}
        sizes = (prod or {}).get("sizes") or list(stock)
        if stock and sizes and all(isinstance(stock.get(sz), (int, float)) and stock.get(sz) <= 0 for sz in sizes):
            await db.products.update_one({"_id": pid}, {"$set": {"sold_out": True}})


@api_router.post("/checkout")
async def create_checkout(req: CheckoutRequest, _open: None = Depends(require_site_open)):
    if not req.items:
        raise HTTPException(status_code=400, detail="Cart is empty")
    order_items = []
    line_items = []
    total_cents = 0
    for item in req.items:
        prod = await db.products.find_one({"slug": item.product_id})
        if not prod:
            from bson import ObjectId
            try:
                prod = await db.products.find_one({"_id": ObjectId(item.product_id)})
            except Exception:
                prod = None
        if not prod:
            raise HTTPException(status_code=400, detail=f"Product unavailable: {item.name}")
        if prod.get("sold_out") or prod.get("hidden"):
            raise HTTPException(status_code=400, detail=f"{prod['name']} is sold out")
        if prod.get("sizes") and item.size not in prod["sizes"]:
            raise HTTPException(status_code=400, detail=f"Size {item.size} isn't available for {prod['name']}")
        left = (prod.get("stock") or {}).get(item.size)
        if isinstance(left, (int, float)) and left < item.qty:
            raise HTTPException(status_code=400, detail=(
                f"{prod['name']} in {item.size} is sold out" if left <= 0
                else f"Only {int(left)} left of {prod['name']} in {item.size}"))
        unit_cents = int(round(prod["price"] * 100))
        total_cents += unit_cents * item.qty
        order_items.append({
            "product_id": str(prod["_id"]), "name": prod["name"], "price": prod["price"],
            "color": item.color, "size": item.size, "qty": item.qty, "image": item.image,
        })
        line_items.append({
            "price_data": {
                "currency": "usd",
                "unit_amount": unit_cents,
                "product_data": {"name": f"{prod['name']} — {item.color} / {item.size}"},
            },
            "quantity": item.qty,
        })
    settings_doc = await get_settings_doc()
    shipping_fee = settings_doc.get("shipping_fee")
    if shipping_fee:
        fee_cents = int(round(float(shipping_fee) * 100))
        total_cents += fee_cents
        order_doc_shipping = fee_cents / 100
        line_items.append({
            "price_data": {
                "currency": "usd",
                "unit_amount": fee_cents,
                "product_data": {"name": "Shipping"},
            },
            "quantity": 1,
        })
    else:
        order_doc_shipping = None
    order_doc = {
        "order_number": await next_order_number(),
        "items": order_items, "amount": total_cents / 100, "currency": "usd",
        "shipping_fee": order_doc_shipping,
        "status": "initiated", "payment_status": "pending",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    result = await db.orders.insert_one(order_doc)
    order_id = str(result.inserted_id)
    try:
        origin = safe_origin(req.origin_url)
        params = dict(
            line_items=line_items,
            mode="payment",
            success_url=f"{origin}/payment/success?session_id={{CHECKOUT_SESSION_ID}}",
            cancel_url=f"{origin}/payment/cancel",
            metadata={"order_id": order_id, "order_number": order_doc["order_number"]},
            client_reference_id=order_doc["order_number"],
            shipping_address_collection={"allowed_countries": settings_doc.get("ship_countries") or ["US"]},
            phone_number_collection={"enabled": True},
            billing_address_collection="auto",
        )
        try:
            # "Keep me updated" box at checkout; buyers who tick it join the list.
            session = stripe.checkout.Session.create(**params, consent_collection={"promotions": "auto"})
        except stripe.error.InvalidRequestError as e:
            if "consent_collection" not in str(e):
                raise
            # Stripe needs its Checkout terms accepted once in the dashboard before this works.
            logger.warning("Checkout opt-in box unavailable, selling without it: %s", e)
            session = stripe.checkout.Session.create(**params)
    except stripe.error.StripeError as e:
        logger.error("Stripe error: %s", e)
        raise HTTPException(status_code=500, detail="Checkout is temporarily unavailable. Please try again in a few minutes.")
    await db.orders.update_one({"_id": result.inserted_id}, {"$set": {"session_id": session.id}})
    return {"checkout_url": session.url, "session_id": session.id}


@api_router.get("/payments/status/{session_id}")
async def payment_status(session_id: str):
    order = await db.orders.find_one({"session_id": session_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if order.get("payment_status") != "paid":
        try:
            session = stripe.checkout.Session.retrieve(session_id)
            if session.payment_status == "paid" or session.status == "complete":
                order = await finalize_order(session) or order
        except stripe.error.StripeError:
            pass
    return {"session_id": session_id, "status": order["status"], "payment_status": order["payment_status"],
            "order_id": str(order["_id"]), "order_number": order.get("order_number", ""),
            "customer_email": order.get("customer_email", "")}


@api_router.post("/stripe/webhook")
async def stripe_webhook(request: Request):
    payload = await request.body()
    sig = request.headers.get("stripe-signature", "")
    try:
        event = stripe.Webhook.construct_event(payload, sig, STRIPE_WEBHOOK_SECRET)
    except (stripe.error.SignatureVerificationError, ValueError):
        raise HTTPException(status_code=400, detail="Invalid signature")
    obj, t = event["data"]["object"], event["type"]
    if t in ("checkout.session.completed", "checkout.session.async_payment_succeeded"):
        if obj.get("payment_status") == "paid":
            await finalize_order(obj)
    elif t == "checkout.session.expired":
        await db.orders.update_one({"session_id": obj["id"]},
                                   {"$set": {"status": "expired", "payment_status": "expired"}})
    return {"status": "ok"}


@api_router.put("/admin/products/order")
async def reorder_products(req: ProductOrder, user: dict = Depends(get_current_admin)):
    from bson import ObjectId
    for n, pid in enumerate(req.ids):
        try:
            await db.products.update_one({"_id": ObjectId(pid)}, {"$set": {"sort_order": n + 1}})
        except Exception:
            continue
    return {"ok": True}


@api_router.get("/orders")
async def list_orders(user: dict = Depends(get_current_admin)):
    docs = await db.orders.find({}).sort("created_at", -1).to_list(100)
    for d in docs:
        d["id"] = str(d.pop("_id"))
    return docs


# ---------- Seed ----------


async def seed_products():
    count = await db.products.count_documents({})
    if count > 0:
        return
    doc = {
        "slug": "mxxvi-hoodie",
        "name": "Morro Archive Hoodie",
        "category": "sweatshirts",
        "price": 75.0,
        "description": "Sun-faded black wash with distressed hood and cuffs. Oversized MXXVI chest print, circle M on the sleeve, kangaroo pocket.",
        "details": ["Sun-faded black wash", "Distressed hood and cuffs", "Oversized MXXVI chest print", "Circle M at left sleeve", "Kangaroo pocket"],
        "images": ["/brand/hoodie-01-flatlay.jpg", "/brand/hoodie-02-front.jpg", "/brand/hoodie-03-back.jpg", "/brand/hoodie-04-chest.jpg", "/brand/hoodie-05-sleeve.jpg"],
        "colors": ["Faded Black"],
        "color_hexes": ["#2B2B2B"],
        "sizes": ["S", "M", "L", "XL"],
        "collections": ["drop-1"],
        "sold_out": False,
        "sort_order": 1,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.products.insert_one(doc)
    logger.info("Seeded Morro Archive Hoodie")


@app.on_event("startup")
async def startup():
    app.state.seed_task = asyncio.create_task(seed_admin())
    app.state.product_task = asyncio.create_task(seed_products())
    app.state.scheduler = asyncio.create_task(studio_router.scheduler())
    try:
        await db.users.create_index("email", unique=True)
        await db.products.create_index("slug", unique=True)
        await audience.ensure_indexes(db)
        await audience.migrate_legacy(db)
    except Exception as e:
        logger.error("startup setup: %s", e)


@app.on_event("shutdown")
async def shutdown_db_client():
    for task in (getattr(app.state, "seed_task", None), getattr(app.state, "product_task", None),
                 getattr(app.state, "scheduler", None)):
        if task:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task
    client.close()


app.include_router(api_router)
app.include_router(audience.build_router(db, get_current_admin))
studio_router = studio.build_router(db, get_current_admin, get_settings_doc)
app.include_router(studio_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)
