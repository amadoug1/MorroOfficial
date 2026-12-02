"""Transactional email through Resend (https://resend.com).

Every send is best-effort: if RESEND_API_KEY isn't set, or Resend is down, the order
still goes through and the problem is logged instead of shown to the shopper.
"""
import asyncio
import html
import json
import logging
import os
import urllib.request

logger = logging.getLogger(__name__)

RESEND_URL = "https://api.resend.com/emails"


def _cfg():
    return {
        "key": os.environ.get("RESEND_API_KEY", ""),
        "sender": os.environ.get("EMAIL_FROM", "MORRO <orders@morroofficial.com>"),
        "owner": os.environ.get("OWNER_EMAIL", ""),
        "site": os.environ.get("SITE_URL", "https://morroofficial.com").rstrip("/"),
    }


def _post(payload: dict, key: str) -> bool:
    req = urllib.request.Request(
        RESEND_URL,
        data=json.dumps(payload).encode(),
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return 200 <= r.status < 300
    except Exception as e:  # noqa: BLE001 — never break checkout over an email
        logger.error("Email send failed: %s", e)
        return False


async def send_email(to: str, subject: str, body_html: str, reply_to: str = "") -> bool:
    cfg = _cfg()
    if not cfg["key"] or not to:
        logger.info("Email skipped (no RESEND_API_KEY or recipient): %s", subject)
        return False
    payload = {"from": cfg["sender"], "to": [to], "subject": subject, "html": body_html}
    if reply_to:
        payload["reply_to"] = reply_to
    return await asyncio.to_thread(_post, payload, cfg["key"])


# ---------- Templates ----------

def _e(v) -> str:
    return html.escape(str(v or ""))


def _shell(title: str, inner: str) -> str:
    site = _cfg()["site"]
    return f"""<!doctype html><html><body style="margin:0;background:#f4f4f2;padding:32px 12px;font-family:Helvetica,Arial,sans-serif;color:#111">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e4e4e0">
<tr><td style="padding:28px 32px;border-bottom:1px solid #111;font-size:22px;letter-spacing:.18em;font-weight:700">MORRO</td></tr>
<tr><td style="padding:32px">
<p style="margin:0 0 20px;font-size:12px;letter-spacing:.16em;color:#777">{_e(title)}</p>
{inner}
</td></tr>
<tr><td style="padding:20px 32px;border-top:1px solid #e4e4e0;font-size:11px;letter-spacing:.12em;color:#888">
THE ART OF BECOMING · <a href="{site}" style="color:#888">{_e(site.replace('https://', ''))}</a></td></tr>
</table></body></html>"""


def _items_table(order: dict) -> str:
    rows = "".join(
        f"""<tr><td style="padding:10px 0;border-bottom:1px solid #eee;font-size:14px">{_e(i.get('name'))}<br>
<span style="font-size:12px;color:#777">{_e(i.get('color'))} / {_e(i.get('size'))} · QTY {_e(i.get('qty'))}</span></td>
<td style="padding:10px 0;border-bottom:1px solid #eee;font-size:14px;text-align:right;white-space:nowrap">${i.get('price', 0) * i.get('qty', 1):,.2f}</td></tr>"""
        for i in order.get("items", [])
    )
    ship = order.get("shipping_fee")
    ship_row = (
        f'<tr><td style="padding:10px 0;font-size:13px;color:#555">Shipping</td>'
        f'<td style="padding:10px 0;font-size:13px;text-align:right">${ship:,.2f}</td></tr>' if ship else ""
    )
    return f"""<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{rows}{ship_row}
<tr><td style="padding:14px 0 0;font-size:14px;font-weight:700">Total</td>
<td style="padding:14px 0 0;font-size:14px;font-weight:700;text-align:right">${order.get('amount', 0):,.2f} USD</td></tr></table>"""


def _address(order: dict) -> str:
    s = order.get("shipping") or {}
    a = s.get("address") or {}
    lines = [s.get("name"), a.get("line1"), a.get("line2"),
             " ".join(x for x in [a.get("city"), a.get("state"), a.get("postal_code")] if x), a.get("country")]
    return "<br>".join(_e(x) for x in lines if x)


def customer_receipt(order: dict) -> tuple:
    num = order.get("order_number", "")
    first = (order.get("customer_name") or "").split(" ")[0]
    inner = f"""<h1 style="margin:0 0 12px;font-size:24px">Thank you{', ' + _e(first) if first else ''}.</h1>
<p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#444">Your order <strong>{_e(num)}</strong> is confirmed.
We'll email you again with tracking as soon as it ships.</p>
{_items_table(order)}
<p style="margin:28px 0 6px;font-size:12px;letter-spacing:.14em;color:#777">SHIPPING TO</p>
<p style="margin:0;font-size:14px;line-height:1.6">{_address(order)}</p>
<p style="margin:28px 0 0;font-size:13px;line-height:1.6;color:#555">Questions? Just reply to this email.</p>"""
    return f"Your MORRO order {num} is confirmed", _shell(f"ORDER {num}", inner)


def owner_new_order(order: dict) -> tuple:
    num = order.get("order_number", "")
    site = _cfg()["site"]
    inner = f"""<h1 style="margin:0 0 12px;font-size:22px">New order — ${order.get('amount', 0):,.2f}</h1>
<p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#444">
{_e(order.get('customer_name'))} · {_e(order.get('customer_email'))}{' · ' + _e(order.get('customer_phone')) if order.get('customer_phone') else ''}</p>
{_items_table(order)}
<p style="margin:28px 0 6px;font-size:12px;letter-spacing:.14em;color:#777">SHIP TO</p>
<p style="margin:0 0 28px;font-size:14px;line-height:1.6">{_address(order)}</p>
<a href="{site}/admin?tab=orders" style="display:inline-block;background:#111;color:#fff;padding:14px 22px;font-size:12px;letter-spacing:.14em;text-decoration:none">OPEN IN STUDIO</a>"""
    return f"New order {num} — ${order.get('amount', 0):,.2f}", _shell(f"ORDER {num}", inner)


def owner_contact(msg: dict) -> tuple:
    inner = f"""<h1 style="margin:0 0 12px;font-size:22px">{_e(msg.get('subject') or 'New message')}</h1>
<p style="margin:0 0 20px;font-size:14px;color:#444">From {_e(msg.get('name'))} · {_e(msg.get('email'))}</p>
<p style="margin:0;font-size:14px;line-height:1.7;white-space:pre-wrap">{_e(msg.get('message'))}</p>
<p style="margin:24px 0 0;font-size:12px;color:#777">Reply to this email to answer them directly.</p>"""
    return f"Website message: {msg.get('subject') or msg.get('name')}", _shell("CLIENT SERVICES", inner)


async def order_paid(order: dict):
    cfg = _cfg()
    subject, body = customer_receipt(order)
    await send_email(order.get("customer_email", ""), subject, body, reply_to=cfg["owner"])
    if cfg["owner"]:
        subject, body = owner_new_order(order)
        await send_email(cfg["owner"], subject, body, reply_to=order.get("customer_email", ""))


async def contact_received(msg: dict):
    cfg = _cfg()
    if cfg["owner"]:
        subject, body = owner_contact(msg)
        await send_email(cfg["owner"], subject, body, reply_to=msg.get("email", ""))
