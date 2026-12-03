"""Text messages through Twilio.

Switched off until TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM (a number or a
Messaging Service SID starting with MG) are set on the server. Until then every send is a
no-op and Studio says texts are waiting on Twilio.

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

logger = logging.getLogger(__name__)

BRAND = "MORRO"
CONFIRM_TEXT = (f"{BRAND}: Reply Y to get drop alerts by text. Up to 6 msgs/mo. "
                "Msg & data rates may apply. Reply HELP for help, STOP to cancel.")
WELCOME_TEXT = (f"{BRAND}: You're in. You'll get a text when each drop opens. "
                "Reply STOP to cancel, HELP for help.")
HELP_TEXT = (f"{BRAND} drop alerts. Help: support@morroofficial.com. "
             "Up to 6 msgs/mo. Msg & data rates may apply. Reply STOP to cancel.")
STOP_TEXT = f"{BRAND}: You're unsubscribed and won't get more texts. Reply START to rejoin."

YES_WORDS = {"Y", "YES", "JOIN", "CONFIRM"}
STOP_WORDS = {"STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT"}
START_WORDS = {"START", "UNSTOP"}
HELP_WORDS = {"HELP", "INFO"}


def _cfg():
    return {
        "sid": os.environ.get("TWILIO_ACCOUNT_SID", ""),
        "token": os.environ.get("TWILIO_AUTH_TOKEN", ""),
        "sender": os.environ.get("TWILIO_FROM", ""),
    }


def enabled() -> bool:
    c = _cfg()
    return bool(c["sid"] and c["token"] and c["sender"])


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
