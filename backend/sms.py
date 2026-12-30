"""Text messages through Twilio.

The keys come from Studio → Connections (or TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM
on the server). A toll-free number stays switched off until Twilio approves it, because carriers
drop everything sent before that. Until then every send is a no-op.

Consent flow (required for US marketing texts / 10DLC):
  1. Someone ticks the SMS box on the site  -> sms_status "pending"
  2. We text "Reply Y to confirm"            -> they reply Y -> "subscribed"
  3. STOP at any time                        -> "unsubscribed" (START turns it back on)
Only "subscribed" numbers ever get drop texts.
"""
import asyncio
import base64
import hashlib
import hmac
import logging
import os
import urllib.parse
import urllib.request
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

logger = logging.getLogger(__name__)

BRAND = "MORRO"
CONFIRM_TEXT = (f"{BRAND}: Reply Y to get restock alerts by text. Up to 6 msgs/mo. "
                "Msg & data rates may apply. Reply HELP for help, STOP to cancel.")
WELCOME_TEXT = (f"{BRAND}: You're in. You'll get a text when each drop opens. "
                "Reply STOP to cancel, HELP for help.")
HELP_TEXT = (f"{BRAND} alerts. Help: contact@morroofficial.com. "
             "Up to 6 msgs/mo. Msg & data rates may apply. Reply STOP to cancel.")
STOP_TEXT = f"{BRAND}: You're unsubscribed and won't get more texts. Reply START to rejoin."

YES_WORDS = {"Y", "YES", "JOIN", "CONFIRM"}
STOP_WORDS = {"STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT"}
START_WORDS = {"START", "UNSTOP"}
HELP_WORDS = {"HELP", "INFO"}


# Marketing texts only go out 11 AM–9 PM New York time, which is never before 8 AM or after 9 PM
# anywhere in the lower 48 (the legal window is 8–9, in the reader's own time).
TZ = ZoneInfo("America/New_York")
OPENS, CLOSES = time(11, 0), time(20, 45)

_saved: dict = {}  # filled from Studio → Connections


def use(sid: str = "", token: str = "", sender: str = "", approved: bool = False):
    _saved.clear()
    if sid and token and sender:
        _saved.update(sid=sid, token=token, sender=sender, approved=approved)


def in_hours(now: datetime = None) -> bool:
    return OPENS <= (now or datetime.now(timezone.utc)).astimezone(TZ).time() < CLOSES


def next_open(now: datetime = None) -> datetime:
    """When texting hours next start."""
    local = (now or datetime.now(timezone.utc)).astimezone(TZ)
    day = local.date() + timedelta(days=0 if local.time() < OPENS else 1)
    return datetime.combine(day, OPENS, TZ).astimezone(timezone.utc)


def toll_free(number: str) -> bool:
    return number[:5] in {"+1800", "+1833", "+1844", "+1855", "+1866", "+1877", "+1888"}


def _cfg():
    if _saved:
        return dict(_saved)
    return {
        "sid": os.environ.get("TWILIO_ACCOUNT_SID", ""),
        "token": os.environ.get("TWILIO_AUTH_TOKEN", ""),
        "sender": os.environ.get("TWILIO_FROM", ""),
        "approved": True,
    }


def enabled() -> bool:
    c = _cfg()
    return bool(c["sid"] and c["token"] and c["sender"] and c["approved"])


def _post(to: str, body: str) -> bool:
    c = _cfg()
    data = {"To": to, "Body": body}
    if c["sender"].startswith("MG"):
        data["MessagingServiceSid"] = c["sender"]
    else:
        data["From"] = c["sender"]
    auth = base64.b64encode(f"{c['sid']}:{c['token']}".encode()).decode()
    req = urllib.request.Request(
        f"https://api.twilio.com/2010-04-01/Accounts/{c['sid']}/Messages.json",
        data=urllib.parse.urlencode(data).encode(),
        headers={"Authorization": f"Basic {auth}", "User-Agent": "morro-api/1.0"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return 200 <= r.status < 300
    except Exception as e:  # noqa: BLE001 — a failed text never breaks a signup
        logger.error("SMS send failed: %s", e)
        return False


async def send(to: str, body: str) -> bool:
    if not enabled() or not to:
        return False
    return await asyncio.to_thread(_post, to, body)


def valid_signature(url: str, params: dict, signature: str) -> bool:
    """Twilio signs webhooks: HMAC-SHA1 of the URL plus sorted POST params."""
    token = _cfg()["token"]
    if not token or not signature:
        return False
    payload = url + "".join(f"{k}{params[k]}" for k in sorted(params))
    digest = base64.b64encode(hmac.new(token.encode(), payload.encode(), hashlib.sha1).digest()).decode()
    return hmac.compare_digest(digest, signature)


def keyword(body: str) -> str:
    word = (body or "").strip().upper().strip(".!")
    if word in YES_WORDS:
        return "yes"
    if word in STOP_WORDS:
        return "stop"
    if word in START_WORDS:
        return "start"
    if word in HELP_WORDS:
        return "help"
    return ""
