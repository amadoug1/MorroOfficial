from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

import asyncio
import hashlib
import hmac
import secrets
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
from fastapi import FastAPI, APIRouter, HTTPException, Depends, Request, Response, Query, BackgroundTasks
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo.errors import DuplicateKeyError

import audience
import automations
import clover
import connections
import inperson
import notify
import sales
import stock
import studio
import usps

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

stripe.api_key = os.environ.get("STRIPE_SECRET_KEY", "")
STRIPE_WEBHOOK_SECRET = os.environ.get("STRIPE_WEBHOOK_SECRET", "")
STRIPE_PUBLISHABLE_KEY = os.environ.get("STRIPE_PUBLISHABLE_KEY", "")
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
    # The counts the form opened with. Sales made while it was open stay counted.
    stock_seen: Optional[dict] = None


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
    ui: Optional[str] = None  # "elements" = on-site checkout with live USPS shipping


class ShippingUpdate(BaseModel):
    checkout_session_id: str
    shipping_details: dict
    phone: Optional[str] = None


class ExpressRequest(BaseModel):
    checkout_session_id: str
    shipping_option: str  # display name of the option picked on the page
    email: Optional[str] = None


class CheckoutOptIn(BaseModel):
    checkout_session_id: str
    opt_in: bool = False


class CheckoutContact(BaseModel):
    checkout_session_id: str
    email: EmailStr


class SettingsUpdate(BaseModel):
    drop_mode: Optional[bool] = None
    drop_label: Optional[str] = None
    drop_at: Optional[str] = None
    drop_display_date: Optional[str] = None
    drop_password: Optional[str] = None
    announcement_text: Optional[str] = None
    shipping_fee: Optional[float] = None
    shipping_options: Optional[List[dict]] = None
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
    "drop_label": "MORRO ARCHIVE HOODIE",
    "drop_at": "",
    "drop_display_date": "FRI 05 DEC / 7:00 PM EST",
    "drop_password": "",
    "announcement_text": "MORRO ARCHIVE HOODIE — AVAILABLE NOW",
    "shipping_fee": None,
    # Choices shown at Stripe Checkout. Empty list = fall back to the flat shipping_fee.
    "shipping_options": [
        {"name": "Standard Shipping", "amount": 8.99, "min_days": 5, "max_days": 7},
        {"name": "Priority Shipping", "amount": 12.99, "min_days": 3, "max_days": 5},
        {"name": "Express Shipping", "amount": 19.99, "min_days": 1, "max_days": 3},
    ],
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
        "body": "Restock alerts and news from MORRO OFFICIAL. Nothing else.",
        "button": "JOIN",
        "image": "/brand/hoodie-02-front.jpg",
    },
    # The current sale (see sales.py). Set in Studio → Sale.
    "sale": None,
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
    device: Optional[str] = None


# ---------- Auth ----------

def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))


def create_access_token(user_id: str, email: str, role: str, version: int = 0) -> str:
    # "tv" ties the token to the account's token_version: bumping it signs out every device.
    payload = {"sub": user_id, "email": email, "role": role, "tv": version,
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
    user = await db.users.find_one({"email": payload.get("email")},
                                   {"_id": 0, "password_hash": 0, "seed_marker": 0, "trusted_devices.hash": 0})
    if not user or user.get("role") != "admin":
        return None
    if payload.get("tv", 0) != user.get("token_version", 0):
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


def _seed_marker(plain: str, hashed: str) -> str:
    # Remembers which ADMIN_PASSWORD(_HASH) was last applied, without storing the password.
    if hashed:
        return "h:" + hashlib.sha256(hashed.encode()).hexdigest()[:24]
    if plain:
        return "p:" + hmac.new(JWT_SECRET.encode(), plain.encode(), hashlib.sha256).hexdigest()[:24]
    return ""


async def seed_admin():
    """Make ADMIN_EMAIL the one admin. A new ADMIN_PASSWORD_HASH (or ADMIN_PASSWORD) on the
    server is applied once; a password changed later in Studio is kept until the env changes."""
    email = (os.environ.get("ADMIN_EMAIL") or "").lower().strip()
    if not email:
        logger.warning("ADMIN_EMAIL is not set; no admin account")
        return
    hashed = os.environ.get("ADMIN_PASSWORD_HASH", "").strip()
    plain = os.environ.get("ADMIN_PASSWORD", "")
    marker = _seed_marker(plain, hashed)
    now = datetime.now(timezone.utc).isoformat()

    retired = await db.users.update_many({"role": "admin", "email": {"$ne": email}},
                                         {"$set": {"role": "retired", "retired_at": now},
                                          "$inc": {"token_version": 1}})
    if retired.modified_count:
        logger.info("Retired %d old admin account(s)", retired.modified_count)

    user = await db.users.find_one({"email": email})
    if user is None:
        if not marker:
            logger.warning("No ADMIN_PASSWORD_HASH set; admin %s not created", email)
            return
        await db.users.insert_one({
            "email": email, "password_hash": hashed or hash_password(plain),
            "name": "MORRO Admin", "role": "admin", "token_version": 0,
            "seed_marker": marker, "created_at": now,
        })
        logger.info("Admin created: %s", email)
        return
    update = {"$set": {"role": "admin"}}
    if marker and user.get("seed_marker") != marker:
        update["$set"].update(password_hash=hashed or hash_password(plain), seed_marker=marker,
                              password_changed_at=now)
        update["$inc"] = {"token_version": 1}
        logger.info("Admin password updated from server settings")
    await db.users.update_one({"_id": user["_id"]}, update)


# ---- Sign-in protection: 5 wrong passwords in 15 minutes locks that email (and network) ----
LOCK_LIMIT = 5
LOCK_WINDOW = timedelta(minutes=15)
_DUMMY_HASH = bcrypt.hashpw(b"timing-equaliser", bcrypt.gensalt()).decode()
LOCKED_MSG = "Too many attempts. Sign-in is paused for 15 minutes."


def _lock_keys(email: str, request: Request) -> list:
    return ["email:" + email, "ip:" + audience._client_ip(request)]


async def _is_locked(keys: list) -> bool:
    since = datetime.now(timezone.utc) - LOCK_WINDOW
    for k in keys:
        if await db.login_fails.count_documents({"key": k, "at": {"$gte": since}}) >= LOCK_LIMIT:
            return True
    return False


async def _record_fail(keys: list) -> bool:
    """Log a failed attempt; True when this attempt just triggered the lock."""
    now = datetime.now(timezone.utc)
    await db.login_fails.insert_many([{"key": k, "at": now} for k in keys])
    n = await db.login_fails.count_documents({"key": keys[0], "at": {"$gte": now - LOCK_WINDOW}})
    return n == LOCK_LIMIT


def _set_session(response: Response, token: str):
    response.set_cookie(key="access_token", value=token, httponly=True, secure=True,
                        samesite="none", max_age=43200, path="/")


def _when_where(request: Request) -> dict:
    return {"ip": audience._client_ip(request), "ua": request.headers.get("user-agent", "")[:200],
            "at": datetime.now(timezone.utc).isoformat()}


# ---- Two-step sign-in: a 6-digit email code the first time a device signs in ----
TWO_STEP = os.environ.get("TWO_STEP", "on").lower() != "off"  # emergency switch if email breaks
CODE_TTL = timedelta(minutes=10)
CODE_TRIES = 5
DEVICE_DAYS = 30
MAX_DEVICES = 10


def _sha(v: str) -> str:
    return hashlib.sha256(v.encode()).hexdigest()


def _code_hash(challenge_id: str, code: str) -> str:
    return hmac.new(JWT_SECRET.encode(), f"{challenge_id}:{code}".encode(), hashlib.sha256).hexdigest()


def _device_trusted(user: dict, device: str) -> bool:
    if not device:
        return False
    h, now = _sha(device), datetime.now(timezone.utc).isoformat()
    return any(d.get("hash") == h and d.get("expires", "") > now for d in user.get("trusted_devices", []))


async def _trust_device(user_id, request: Request) -> str:
    token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    entry = {"hash": _sha(token), "created": now.isoformat(),
             "expires": (now + timedelta(days=DEVICE_DAYS)).isoformat(),
             "device": notify._device(request.headers.get("user-agent", ""))}
    # Newest first, keep at most MAX_DEVICES, drop expired.
    await db.users.update_one({"_id": user_id}, {"$pull": {"trusted_devices": {"expires": {"$lte": now.isoformat()}}}})
    await db.users.update_one({"_id": user_id}, {"$push": {"trusted_devices": {"$each": [entry], "$position": 0, "$slice": MAX_DEVICES}}})
    return token


async def _finish_login(user: dict, request: Request, response: Response, background: BackgroundTasks,
                        new_device: bool = False) -> dict:
    email = user["email"]
    await db.login_fails.delete_many({"key": "email:" + email})
    version = user.get("token_version", 0)
    token = create_access_token(str(user["_id"]), email, user.get("role", "admin"), version)
    _set_session(response, token)
    where = _when_where(request)
    await db.users.update_one({"_id": user["_id"]}, {"$set": {"last_login": where}})
    background.add_task(notify.security_alert, email, "newdevice" if new_device else "signin", where)
    return {"email": email, "name": user.get("name", ""), "role": user.get("role", "admin"), "token": token}


def _mask(email: str) -> str:
    name, _, domain = email.partition("@")
    return (name[:1] + "•" * max(1, len(name) - 1)) + "@" + domain


async def _send_code(user: dict, request: Request) -> dict:
    code = f"{secrets.randbelow(1_000_000):06d}"
    cid = secrets.token_urlsafe(18)
    now = datetime.now(timezone.utc)
    await db.login_challenges.insert_one({
        "_id": cid, "email": user["email"], "code": _code_hash(cid, code), "tries": 0,
        "expires": now + CODE_TTL, "sent_at": now, "at": now})
    sent = await notify.login_code(user["email"], code, _when_where(request))
    if not sent:
        await db.login_challenges.delete_one({"_id": cid})
        raise HTTPException(status_code=503, detail="Couldn't send the sign-in code. Try again in a minute.")
    return {"two_step": True, "challenge": cid, "sent_to": _mask(user["email"])}


@api_router.post("/auth/login")
async def login(req: LoginRequest, request: Request, response: Response, background: BackgroundTasks):
    email = req.email.lower().strip()
    keys = _lock_keys(email, request)
    if await _is_locked(keys):
        raise HTTPException(status_code=429, detail=LOCKED_MSG)
    user = await db.users.find_one({"email": email, "role": "admin"})
    # Always run bcrypt, so a wrong email takes as long as a wrong password.
    ok = verify_password(req.password[:200], user["password_hash"] if user else _DUMMY_HASH)
    if not user or not ok:
        if await _record_fail(keys) and user:
            background.add_task(notify.security_alert, email, "locked", _when_where(request))
        raise HTTPException(status_code=401, detail="Invalid email or password")
    if TWO_STEP and not _device_trusted(user, req.device or ""):
        return await _send_code(user, request)
    return await _finish_login(user, request, response, background)


class CodeCheck(BaseModel):
    challenge: str
    code: str
    remember: bool = True


@api_router.post("/auth/verify")
async def verify_code(req: CodeCheck, request: Request, response: Response, background: BackgroundTasks):
    ch = await db.login_challenges.find_one({"_id": req.challenge[:64]})
    if not ch or ch["expires"].replace(tzinfo=timezone.utc) < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="That code expired. Sign in again for a new one.")
    keys = _lock_keys(ch["email"], request)
    if await _is_locked(keys):
        raise HTTPException(status_code=429, detail=LOCKED_MSG)
    code = "".join(c for c in req.code if c.isdigit())[:6]
    if not hmac.compare_digest(ch["code"], _code_hash(ch["_id"], code)):
        tries = ch.get("tries", 0) + 1
        await _record_fail(keys)
        if tries >= CODE_TRIES:
            await db.login_challenges.delete_one({"_id": ch["_id"]})
            raise HTTPException(status_code=400, detail="Too many wrong codes. Sign in again for a new one.")
        await db.login_challenges.update_one({"_id": ch["_id"]}, {"$set": {"tries": tries}})
        raise HTTPException(status_code=400, detail="Wrong code. Check the latest email and try again.")
    await db.login_challenges.delete_one({"_id": ch["_id"]})
    user = await db.users.find_one({"email": ch["email"], "role": "admin"})
    if not user:
        raise HTTPException(status_code=401, detail="Invalid email or password")
    result = await _finish_login(user, request, response, background, new_device=True)
    if req.remember:
        result["device"] = await _trust_device(user["_id"], request)
    return result


class CodeResend(BaseModel):
    challenge: str


@api_router.post("/auth/resend")
async def resend_code(req: CodeResend, request: Request):
    ch = await db.login_challenges.find_one({"_id": req.challenge[:64]})
    if not ch or ch["expires"].replace(tzinfo=timezone.utc) < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="That code expired. Sign in again for a new one.")
    if datetime.now(timezone.utc) - ch["sent_at"].replace(tzinfo=timezone.utc) < timedelta(seconds=45):
        raise HTTPException(status_code=429, detail="Give it a minute before asking for another code.")
    user = await db.users.find_one({"email": ch["email"], "role": "admin"})
    if not user:
        raise HTTPException(status_code=400, detail="Sign in again for a new code.")
    await db.login_challenges.delete_one({"_id": ch["_id"]})
    return await _send_code(user, request)


@api_router.post("/auth/logout")
async def logout(response: Response):
    response.delete_cookie("access_token", path="/", secure=True, samesite="none")
    return {"ok": True}


@api_router.post("/auth/logout-all")
async def logout_all(response: Response, user: dict = Depends(get_current_admin)):
    await db.users.update_one({"email": user["email"]}, {"$inc": {"token_version": 1}, "$set": {"trusted_devices": []}})
    response.delete_cookie("access_token", path="/", secure=True, samesite="none")
    return {"ok": True}


class PasswordChange(BaseModel):
    current_password: str
    new_password: str


@api_router.post("/auth/password")
async def change_password(req: PasswordChange, request: Request, response: Response,
                          background: BackgroundTasks, user: dict = Depends(get_current_admin)):
    email = user["email"]
    keys = _lock_keys(email, request)
    if await _is_locked(keys):
        raise HTTPException(status_code=429, detail=LOCKED_MSG)
    doc = await db.users.find_one({"email": email})
    if not verify_password(req.current_password[:200], doc["password_hash"]):
        await _record_fail(keys)
        raise HTTPException(status_code=400, detail="Current password is wrong")
    new = req.new_password
    if len(new) < 10 or len(new) > 200:
        raise HTTPException(status_code=400, detail="Use at least 10 characters")
    if new == req.current_password:
        raise HTTPException(status_code=400, detail="Pick a password you haven't used here")
    if new.lower() in {email, email.split("@")[0]} or new.lower() in {"password123", "morroofficial", "morro12345"}:
        raise HTTPException(status_code=400, detail="That password is too easy to guess")
    version = doc.get("token_version", 0) + 1
    await db.users.update_one({"_id": doc["_id"]}, {"$set": {
        "password_hash": hash_password(new), "token_version": version, "trusted_devices": [],
        "password_changed_at": datetime.now(timezone.utc).isoformat()}})
    token = create_access_token(str(doc["_id"]), email, doc.get("role", "admin"), version)
    _set_session(response, token)
    device = await _trust_device(doc["_id"], request)
    background.add_task(notify.security_alert, email, "password", _when_where(request))
    return {"ok": True, "token": token, "device": device}


@api_router.get("/auth/me")
async def me(user: dict = Depends(get_current_admin)):
    return user


# ---------- Products ----------

def product_public(doc: dict) -> dict:
    doc["id"] = str(doc.pop("_id"))
    return doc


def clean_product(p: "ProductCreate") -> dict:
    doc = p.model_dump(exclude={"stock_seen"})
    counts = {}
    for size, qty in (doc.get("stock") or {}).items():
        if size in doc.get("sizes", []) and qty not in (None, ""):
            try:
                counts[size] = max(0, int(qty))
            except (TypeError, ValueError):
                continue
    doc["stock"] = counts
    return doc


@api_router.get("/products")
async def list_products(
    request: Request,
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
    # Studio gets drafts and regular prices; shoppers get what's on the site, at the price they pay.
    # A signed-out Studio must get an error here: sale prices in its product editor could be saved as regular ones.
    for_studio = include_all
    if for_studio and not await admin_from_request(request):
        raise HTTPException(status_code=401, detail="You've been signed out. Sign in again.")
    if not for_studio:
        query["hidden"] = {"$ne": True}
    cursor = db.products.find(query).sort([("sort_order", 1), ("created_at", 1)])
    docs = await cursor.to_list(200)
    sale = None if for_studio else (await get_settings_doc()).get("sale")
    return [product_public(sales.apply(d, sale)) for d in docs]


@api_router.get("/products/{slug}")
async def get_product(slug: str, _open: None = Depends(require_site_open)):
    doc = await db.products.find_one({"slug": slug})
    if not doc:
        raise HTTPException(status_code=404, detail="Product not found")
    return product_public(sales.apply(doc, (await get_settings_doc()).get("sale")))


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
    new, now = clean_product(p), await db.products.find_one({"_id": ObjectId(product_id)}) or {}
    if p.stock_seen is not None:
        for size, typed in new["stock"].items():
            seen, live = p.stock_seen.get(size), (now.get("stock") or {}).get(size)
            if stock.is_number(seen) and stock.is_number(live):
                new["stock"][size] = max(0, int(live) + typed - int(seen))
    result = await db.products.update_one({"_id": ObjectId(product_id)}, {
        "$set": new, **({"$unset": {"sold_out_auto": ""}} if new["sold_out"] != bool(now.get("sold_out")) else {})})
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
    s["sale"] = sales.admin_view(doc.get("sale"))
    return s


@api_router.get("/settings")
async def get_settings(request: Request):
    doc = await get_settings_doc()
    public = {k: v for k, v in doc.items() if k not in ("_id", "key", "drop_password", "automations", "checkout_since")}
    public["drop_mode"] = drop_is_live(doc)
    public["access"] = await site_access(request, doc)
    public["sale"] = None
    if sales.is_live(doc.get("sale")) and (public["access"] or not public["drop_mode"]):
        public["sale"] = sales.public_view(doc["sale"], await db.products.find({}).sort("sort_order", 1).to_list(200))
    return public


@api_router.get("/admin/settings")
async def get_admin_settings(user: dict = Depends(get_current_admin)):
    return settings_admin(await get_settings_doc())


@api_router.put("/settings")
async def update_settings(payload: SettingsUpdate, user: dict = Depends(get_current_admin)):
    update = payload.model_dump(exclude_unset=True)
    if "shipping_options" in update:
        update["shipping_options"] = clean_shipping_options(update["shipping_options"])
        update["shipping_fee"] = None  # the options replace the old flat fee
    await get_settings_doc()
    if update:
        await db.settings.update_one({"key": "site"}, {"$set": update}, upsert=True)
    return settings_admin(await get_settings_doc())


# ---------- Sale ----------

async def _sale_summary(sale: Optional[dict]) -> dict:
    """How the sale is doing: paid orders that got a sale price."""
    if not sale:
        return {"orders": 0, "items": 0, "sales": 0}
    orders = await db.orders.find({"sale_id": sale.get("id"), "payment_status": {"$in": studio.PAID}},
                                  {"items": 1, "amount": 1, "refunded_amount": 1}).to_list(5000)
    return {"orders": len(orders),
            "items": sum(i.get("qty", 1) for o in orders for i in o.get("items", []) if i.get("compare_at")),
            "sales": round(sum((o.get("amount") or 0) - (o.get("refunded_amount") or 0) for o in orders), 2)}


async def _close_outdated_checkouts(sale_id: str):
    """After the owner ends a sale or raises a price, close checkouts still open at the lower price."""
    since = (datetime.now(timezone.utc) - timedelta(hours=25)).isoformat()  # Stripe closes them at 24
    orders = await db.orders.find({"sale_id": sale_id, "payment_status": "pending",
                                   "created_at": {"$gte": since}}).to_list(5000)
    sale = (await get_settings_doc()).get("sale")
    now_price = {str(p["_id"]): sales.apply(p, sale)["price"] for p in await db.products.find({}).to_list(200)}
    for order in orders:
        if not any(i["price"] < now_price.get(i["product_id"], 0) for i in order.get("items", [])):
            continue
        for sid in [*(order.get("express_session_ids") or []), order.get("session_id")]:
            try:
                await asyncio.to_thread(stripe.checkout.Session.expire, sid)
            except stripe.error.InvalidRequestError:
                pass  # already paid or closed
            except Exception as e:
                logger.error("Could not close checkout for %s: %s", order.get("order_number"), e)


@api_router.get("/admin/sale")
async def get_sale(user: dict = Depends(get_current_admin)):
    sale = (await get_settings_doc()).get("sale")
    return {"sale": sales.admin_view(sale), "summary": await _sale_summary(sale)}


@api_router.put("/admin/sale")
async def save_sale(req: sales.SaleUpdate, background: BackgroundTasks, user: dict = Depends(get_current_admin)):
    previous = (await get_settings_doc()).get("sale")
    try:
        sale = sales.build(req, await db.products.find({}).to_list(200), previous)
    except sales.SaleError as e:
        raise HTTPException(status_code=400, detail=str(e))
    await db.settings.update_one({"key": "site"}, {"$set": {"sale": sale}})
    if sales.is_live(previous):
        background.add_task(_close_outdated_checkouts, previous.get("id"))
    return await get_sale(user)


@api_router.post("/admin/sale/end")
async def end_sale(background: BackgroundTasks, user: dict = Depends(get_current_admin)):
    sale = (await get_settings_doc()).get("sale")
    if sales.status(sale) not in ("live", "scheduled"):
        raise HTTPException(status_code=400, detail="There's no sale to end.")
    now = datetime.now(timezone.utc).isoformat()
    await db.settings.update_one({"key": "site"}, {"$set": {
        "sale.enabled": False, "sale.ended_early_at": now, "sale.updated_at": now}})
    background.add_task(_close_outdated_checkouts, sale.get("id"))
    return await get_sale(user)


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


def by_session(sid: str) -> dict:
    """An order is found by its checkout session or by an Apple Pay / Google Pay session made for it."""
    return {"$or": [{"session_id": sid}, {"express_session_ids": sid}]}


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
    cost = _get(session, "shipping_cost")
    if cost:
        update["shipping_fee"] = (_get(cost, "amount_total", 0) or 0) / 100
        rate = _get(cost, "shipping_rate")
        try:
            if isinstance(rate, str):
                rate = await asyncio.to_thread(stripe.ShippingRate.retrieve, rate)
            update["shipping_method"] = _get(rate, "display_name", "") or None
            update["shipping_service"] = _get(_get(rate, "metadata", {}), "usps_service") or None
        except Exception:  # noqa: BLE001 — the method name is nice to have
            pass
    pi_id = update.get("stripe_payment_intent_id")
    if isinstance(pi_id, str):
        try:  # card brand and last 4 for the receipt; skipped quietly if Stripe can't be reached
            pi = await asyncio.to_thread(stripe.PaymentIntent.retrieve, pi_id, expand=["latest_charge"])
            card = _get(_get(_get(pi, "latest_charge", {}), "payment_method_details", {}), "card", {})
            if _get(card, "last4"):
                update["payment_method"] = {"brand": _get(card, "brand", ""), "last4": _get(card, "last4")}
        except Exception:  # noqa: BLE001
            pass
    sid = _get(session, "id")
    if not shipping or not update.get("customer_phone"):
        # Wallet payments carry no address: it was priced and saved on the checkout page.
        priced = (await db.orders.find_one(by_session(sid), {"priced_shipping": 1}) or {}).get("priced_shipping") or {}
        if not shipping and priced.get("address"):
            update["shipping"] = {"name": priced.get("name", ""), "address": priced["address"]}
            update["customer_name"] = update.get("customer_name") or priced.get("name", "")
        if not update.get("customer_phone") and priced.get("phone"):
            update["customer_phone"] = priced["phone"]
    update = {k: v for k, v in update.items() if v not in (None, "")}
    update["session_id"] = sid  # the session that was actually paid
    await db.orders.update_one(by_session(sid), {"$set": update})
    # Claim the email send atomically so the webhook and the success page never both send.
    order = await db.orders.find_one_and_update(
        {**by_session(sid), "emails_sent": {"$ne": True}}, {"$set": {"emails_sent": True}}, return_document=True)
    if order:
        await take_stock(order)
        await notify.order_paid(order)
        opted_in = (_get(_get(session, "consent", {}), "promotions") == "opt_in"
                    or bool(order.get("marketing_opt_in")))
        try:
            await audience.record_buyer(db, order, opted_in)
        except Exception as e:  # noqa: BLE001 — the list must never block an order
            logger.error("Could not add buyer to the list: %s", e)
    return await db.orders.find_one(by_session(sid))


async def take_stock(order: dict):
    """Count paid items out of stock. Products that hit zero sell out on their own."""
    for i in order.get("items", []):
        await stock.take(db, i.get("product_id"), i.get("size"), int(i.get("qty", 1)))


NO_RETURNS_NOTE = ("All sales are final. MORRO OFFICIAL does not accept returns or offer refunds. "
                   "Please check your size before you pay.")


def clean_shipping_options(raw) -> list:
    """Valid checkout shipping choices (Stripe allows up to 5)."""
    out = []
    for o in raw or []:
        try:
            name = str(o.get("name", "")).strip()[:60]
            amount = round(float(o.get("amount")), 2)
        except (TypeError, ValueError, AttributeError):
            continue
        if not name or amount < 0:
            continue
        lo, hi = o.get("min_days"), o.get("max_days")
        days = isinstance(lo, int) and isinstance(hi, int) and 0 < lo <= hi
        out.append({"name": name, "amount": amount, "min_days": lo if days else None, "max_days": hi if days else None})
    return out[:5]


@api_router.post("/checkout")
async def create_checkout(req: CheckoutRequest, _open: None = Depends(require_site_open)):
    if not req.items:
        raise HTTPException(status_code=400, detail="Cart is empty")
    settings_doc = await get_settings_doc()
    sale = settings_doc.get("sale")
    until = sales.price_until(sale)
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
        prod = sales.apply(prod, sale)
        unit_cents = int(round(prod["price"] * 100))
        total_cents += unit_cents * item.qty
        order_items.append({
            "product_id": str(prod["_id"]), "name": prod["name"], "price": prod["price"],
            "color": item.color, "size": item.size, "qty": item.qty, "image": item.image,
            **({"compare_at": prod["compare_at"]} if prod.get("compare_at") else {}),
        })
        line_items.append({
            "price_data": {
                "currency": "usd",
                "unit_amount": unit_cents,
                "product_data": {"name": f"{prod['name']} — {item.color} / {item.size}"},
            },
            "quantity": item.qty,
        })
    on_sale = any(i.get("compare_at") for i in order_items)
    until = until if on_sale else None
    ship_choices = clean_shipping_options(settings_doc.get("shipping_options"))
    on_site = req.ui == "elements" and bool(STRIPE_PUBLISHABLE_KEY)
    shipping_fee = None if (ship_choices or on_site) else settings_doc.get("shipping_fee")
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
        **({"sale_id": sale.get("id"), "sale_name": sale["name"], "price_until": until} if on_sale else {}),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    result = await db.orders.insert_one(order_doc)
    order_id = str(result.inserted_id)
    if on_site:
        return await _create_onsite_session(req, line_items, order_doc, result.inserted_id, settings_doc)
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
            custom_text={"submit": {"message": NO_RETURNS_NOTE}},
            **sales.checkout_expiry(until),
        )
        if ship_choices:
            params["shipping_options"] = [{"shipping_rate_data": {
                "type": "fixed_amount", "display_name": o["name"],
                "fixed_amount": {"amount": int(round(o["amount"] * 100)), "currency": "usd"},
                **({"delivery_estimate": {
                    "minimum": {"unit": "business_day", "value": o["min_days"]},
                    "maximum": {"unit": "business_day", "value": o["max_days"]}}}
                   if o.get("min_days") and o.get("max_days") else {}),
            }} for o in ship_choices]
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


async def _create_onsite_session(req: CheckoutRequest, line_items: list, order_doc: dict, oid, settings_doc: dict):
    """Checkout on morroofficial.com/checkout. Shipping is priced live by USPS once the address is in."""
    origin = safe_origin(req.origin_url)
    try:
        session = await asyncio.to_thread(
            stripe.checkout.Session.create,
            ui_mode="elements",
            line_items=line_items,
            mode="payment",
            return_url=f"{origin}/payment/success?session_id={{CHECKOUT_SESSION_ID}}",
            metadata={"order_id": str(oid), "order_number": order_doc["order_number"]},
            client_reference_id=order_doc["order_number"],
            shipping_address_collection={"allowed_countries": settings_doc.get("ship_countries") or ["US"]},
            permissions={"update_shipping_details": "server_only"},
            phone_number_collection={"enabled": True},
            **sales.checkout_expiry(order_doc.get("price_until")),
        )
    except stripe.error.StripeError as e:
        logger.error("Stripe error: %s", e)
        await db.orders.delete_one({"_id": oid})
        raise HTTPException(status_code=500, detail="Checkout is temporarily unavailable. Please try again in a few minutes.")
    qty = sum(i["qty"] for i in order_doc["items"])
    await db.orders.update_one({"_id": oid}, {"$set": {"session_id": session.id, "checkout_ui": "elements", "item_count": qty, "return_origin": origin}})
    return {"client_secret": session.client_secret, "session_id": session.id,
            "publishable_key": STRIPE_PUBLISHABLE_KEY, "order_number": order_doc["order_number"],
            "items": [{k: i.get(k) for k in ("product_id", "name", "color", "size", "qty", "image", "price", "compare_at")}
                      for i in order_doc["items"]]}


async def live_shipping_options(dest_zip: str, qty: int) -> list:
    """Checkout shipping choices priced by USPS for this address. Flat prices if USPS is down."""
    settings_doc = await get_settings_doc()
    choices = clean_shipping_options(settings_doc.get("shipping_options")) or clean_shipping_options(
        DEFAULT_SETTINGS["shipping_options"])
    quotes = await usps.quote(dest_zip, qty)
    out = []
    for o in choices:
        service = usps.service_for(o["name"])
        amount = quotes.get(service, o["amount"]) if quotes else o["amount"]
        if quotes and service not in quotes:
            continue  # USPS doesn't offer this service to that address
        out.append({"shipping_rate_data": {
            "type": "fixed_amount", "display_name": o["name"],
            "fixed_amount": {"amount": int(round(amount * 100)), "currency": "usd"},
            "metadata": {"usps_service": service, "priced_by": "usps" if quotes else "flat"},
            **({"delivery_estimate": {
                "minimum": {"unit": "business_day", "value": o["min_days"]},
                "maximum": {"unit": "business_day", "value": o["max_days"]}}}
               if o.get("min_days") and o.get("max_days") else {}),
        }})
    return out


def _shipping_error(message: str):
    return {"type": "error", "message": message}


@api_router.post("/checkout/shipping")
async def update_checkout_shipping(req: ShippingUpdate):
    """Called by the checkout page when the customer saves an address: price it, then lock it in."""
    order = await db.orders.find_one({"session_id": req.checkout_session_id, "checkout_ui": "elements"})
    if not order or order.get("payment_status") == "paid":
        return _shipping_error("This checkout has expired. Go back to your bag and try again.")
    details = req.shipping_details or {}
    addr = details.get("address") or {}
    name = str(details.get("name") or "").strip()[:100]
    clean = {k: (str(addr.get(k) or "").strip()[:120] or None)
             for k in ("line1", "line2", "city", "state", "postal_code", "country")}
    if clean["country"] != "US":
        return _shipping_error("We only ship within the United States right now.")
    if not (name and clean["line1"] and clean["city"] and clean["state"] and clean["postal_code"]):
        return _shipping_error("Enter your full name and shipping address.")
    zip5 = "".join(c for c in clean["postal_code"] if c.isdigit())[:5]
    if len(zip5) != 5:
        return _shipping_error("Enter a valid 5-digit ZIP code.")
    options = await live_shipping_options(zip5, order.get("item_count") or 1)
    if not options:
        return _shipping_error("We can't ship to that address. Check it and try again.")
    try:
        await asyncio.to_thread(
            stripe.checkout.Session.modify, req.checkout_session_id,
            collected_information={"shipping_details": {
                "name": name, "address": {k: v for k, v in clean.items() if v}}},
            shipping_options=options,
        )
    except stripe.error.StripeError as e:
        logger.error("Could not update checkout shipping: %s", e)
        return _shipping_error("We couldn't price shipping for that address. Try again.")
    phone = "".join(c for c in str(req.phone or "") if c.isdigit() or c == "+")[:20] or None
    await db.orders.update_one({"_id": order["_id"]}, {"$set": {
        "priced_shipping": {"name": name, "address": clean, "phone": phone},
        "priced_options": options}})
    return {"type": "object", "value": {"succeeded": True}}


@api_router.post("/checkout/express")
async def express_checkout_session(req: ExpressRequest):
    """A wallet-only session (Apple Pay / Google Pay) for an address already priced on the page.
    The wallet sheet never asks for an address, so the USPS price can't drift from it."""
    order = await db.orders.find_one({"session_id": req.checkout_session_id, "checkout_ui": "elements"})
    if not order or order.get("payment_status") == "paid" or not order.get("priced_shipping"):
        raise HTTPException(status_code=400, detail="Enter your shipping address first.")
    # A checkout Stripe has closed can't be reopened through a wallet at its old prices.
    try:
        opened = await asyncio.to_thread(stripe.checkout.Session.retrieve, req.checkout_session_id)
    except stripe.error.StripeError as e:
        logger.error("Express checkout could not read the session: %s", e)
        raise HTTPException(status_code=500, detail="Apple Pay and Google Pay are unavailable right now.")
    if opened.status != "open":
        raise HTTPException(status_code=400, detail="This checkout has expired. Go back to your bag and try again.")
    option = next((o for o in order.get("priced_options") or []
                   if o["shipping_rate_data"]["display_name"] == req.shipping_option), None)
    if not option:
        raise HTTPException(status_code=400, detail="Pick a shipping method first.")
    line_items = [{
        "price_data": {"currency": "usd", "unit_amount": int(round(i["price"] * 100)),
                       "product_data": {"name": f"{i['name']} — {i['color']} / {i['size']}"}},
        "quantity": i["qty"]} for i in order["items"]]
    origin = safe_origin(order.get("return_origin", ""))
    try:
        session = await asyncio.to_thread(
            stripe.checkout.Session.create,
            ui_mode="elements", mode="payment", line_items=line_items,
            shipping_options=[option],
            return_url=f"{origin}/payment/success?session_id={{CHECKOUT_SESSION_ID}}",
            metadata={"order_id": str(order["_id"]), "order_number": order["order_number"], "wallet": "1"},
            client_reference_id=order["order_number"],
            **sales.checkout_expiry(order.get("price_until")),
            **({"customer_email": req.email.strip()} if req.email and "@" in req.email else {}),
        )
    except stripe.error.StripeError as e:
        logger.error("Express checkout session failed: %s", e)
        raise HTTPException(status_code=500, detail="Apple Pay and Google Pay are unavailable right now.")
    await db.orders.update_one({"_id": order["_id"]}, {"$push": {"express_session_ids": session.id}})
    return {"client_secret": session.client_secret, "session_id": session.id}


@api_router.post("/checkout/opt-in")
async def checkout_opt_in(req: CheckoutOptIn):
    """The 'keep me updated' box on the checkout page. Counted only once the order is paid."""
    await db.orders.update_one({"session_id": req.checkout_session_id, "payment_status": {"$ne": "paid"}},
                               {"$set": {"marketing_opt_in": bool(req.opt_in)}})
    return {"ok": True}


@api_router.post("/checkout/contact")
async def checkout_contact(req: CheckoutContact):
    """Lets the "left at checkout" reminder find someone who's already on the email list. Nobody else is
    remembered, and the answer never says who is on the list."""
    email = str(req.email).lower()
    if await db.subscribers.find_one({"email": email, "email_status": "subscribed"}, {"_id": 1}):
        await db.orders.update_one({"session_id": req.checkout_session_id, "payment_status": "pending"},
                                   {"$set": {"contact_email": email}})
    return {"ok": True}


@api_router.get("/payments/status/{session_id}")
async def payment_status(session_id: str):
    order = await db.orders.find_one(by_session(session_id))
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
        await db.orders.update_one({"session_id": obj["id"], "payment_status": {"$ne": "paid"}},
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
    app.state.jobs = asyncio.create_task(background_jobs())
    try:
        await db.users.create_index("email", unique=True)
        await db.login_fails.create_index("key")
        await db.login_fails.create_index("at", expireAfterSeconds=86400)
        await db.login_challenges.create_index("at", expireAfterSeconds=3600)
        await db.products.create_index("slug", unique=True)
        await db.pos_sales.create_index("key", unique=True)
        await db.pos_sales.create_index("sold_at")
        await db.campaigns.create_index("auto_key", unique=True, sparse=True)
        await audience.ensure_indexes(db)
        await audience.migrate_legacy(db)
    except Exception as e:
        logger.error("startup setup: %s", e)


@app.on_event("shutdown")
async def shutdown_db_client():
    for task in (getattr(app.state, "seed_task", None), getattr(app.state, "product_task", None),
                 getattr(app.state, "scheduler", None), getattr(app.state, "jobs", None)):
        if task:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task
    client.close()


app.include_router(api_router)
app.include_router(audience.build_router(db, get_current_admin))
studio_router = studio.build_router(db, get_current_admin, get_settings_doc)
app.include_router(studio_router)
automation_router = automations.build_router(db, get_current_admin, get_settings_doc, studio_router.deliver)
app.include_router(automation_router)
app.include_router(inperson.build_router(db, get_current_admin, get_settings_doc))
app.include_router(connections.build_router(db, get_current_admin, get_settings_doc, studio_router.emails_left))


async def count_email(n: int):
    await db.counters.update_one({"_id": f"emails:{datetime.now(timezone.utc):%Y-%m-%d}"}, {"$inc": {"n": n}}, upsert=True)


async def background_jobs():
    """Clover every 3 minutes, then the automations every minute. During a deploy two servers run at
    once for a moment, so whoever holds the lease does the work."""
    me, last_clover = secrets.token_hex(8), 0.0
    notify._on_sent = count_email
    while True:
        try:
            now = datetime.now(timezone.utc)
            try:
                await db.locks.update_one(
                    {"_id": "jobs", "$or": [{"by": me}, {"until": {"$lt": now.isoformat()}}]},
                    {"$set": {"by": me, "until": (now + timedelta(minutes=5)).isoformat()}}, upsert=True)
                mine = True
            except DuplicateKeyError:
                mine = False
            await connections.load_texts(db)
            if mine:
                if asyncio.get_running_loop().time() - last_clover > 180 or not last_clover:
                    last_clover = asyncio.get_running_loop().time()
                    if await db.connections.find_one({"_id": "clover"}, {"_id": 1}):
                        await clover.sync(db)
                await connections.refresh_texts(db)
                await automation_router.engine.tick()
        except Exception as e:  # noqa: BLE001
            logger.error("Background jobs: %s", e)
        await asyncio.sleep(60)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)
