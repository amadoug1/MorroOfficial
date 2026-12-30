"""Transactional email through Resend (https://resend.com).

Every send is best-effort: if RESEND_API_KEY isn't set, or Resend is down, the order
still goes through and the problem is logged instead of shown to the shopper.
"""
import asyncio
import html
import json
import logging
import os
import time
import urllib.error
import urllib.request

logger = logging.getLogger(__name__)

RESEND_URL = "https://api.resend.com/emails"


def _cfg():
    return {
        "key": os.environ.get("RESEND_API_KEY", ""),
        "sender": os.environ.get("EMAIL_FROM", "MORRO <orders@morroofficial.com>"),
        "owner": os.environ.get("OWNER_EMAIL", ""),
        "site": os.environ.get("SITE_URL", "https://morroofficial.com").rstrip("/"),
        "api": os.environ.get("API_URL", "https://morro-api-uiv9.onrender.com").rstrip("/"),
        "postal": os.environ.get("POSTAL_ADDRESS", "MORRO OFFICIAL LLC · Philadelphia, PA, USA"),
    }


_on_sent = None  # server.py plugs in a counter so Studio can show today's total


async def _count(n: int):
    if n and _on_sent:
        try:
            await _on_sent(n)
        except Exception as e:  # noqa: BLE001
            logger.error("Email counter: %s", e)


def _post(payload: dict, key: str) -> bool:
    req = urllib.request.Request(
        RESEND_URL,
        data=json.dumps(payload).encode(),
        # Resend's firewall rejects the default Python-urllib user agent (403 / 1010)
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json", "User-Agent": "morro-api/1.0"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return 200 <= r.status < 300
    except Exception as e:  # noqa: BLE001 — never break checkout over an email
        logger.error("Email send failed: %s", e)
        return False


async def send_email(to: str, subject: str, body_html: str, reply_to: str = "", headers: dict = None) -> bool:
    cfg = _cfg()
    if not cfg["key"] or not to:
        logger.info("Email skipped (no RESEND_API_KEY or recipient): %s", subject)
        return False
    payload = {"from": cfg["sender"], "to": [to], "subject": subject, "html": body_html}
    if reply_to:
        payload["reply_to"] = reply_to
    if headers:
        payload["headers"] = headers
    ok = await asyncio.to_thread(_post, payload, cfg["key"])
    await _count(1 if ok else 0)
    return ok


# ---------- Templates ----------
# Editorial style to match the site: black bands, IBM Plex Mono labels, Archivo headlines.
# Table layout with inline styles so it renders in Gmail, Outlook and Apple Mail.

INK = "#111111"
MUTED = "#6B6B6B"
RULE = "#E6E6E3"
SANS = "'Archivo','Helvetica Neue',Helvetica,Arial,sans-serif"
MONO = "'IBM Plex Mono','Helvetica Neue',Helvetica,Arial,sans-serif"


def _e(v) -> str:
    return html.escape(str(v or ""))


def _money(v) -> str:
    return f"${(v or 0):,.2f}"


def _abs(site: str, path: str) -> str:
    """Absolute, email-sized image URL (the -640 variant for our own JPEGs)."""
    if not path:
        return ""
    if "/api/media/" in path and path.endswith(".jpg") and not path.endswith("-sm.jpg"):
        path = path[:-4] + "-sm.jpg"  # uploaded photos: the 720px copy is plenty for email
    if path.startswith("http"):
        return path
    if path.startswith("/brand/") and path.endswith(".jpg") and not path.endswith("-640.jpg"):
        path = path[:-4] + "-640.jpg"
    return site + path


def _label(text: str, color: str = MUTED) -> str:
    return (f'<div style="font-family:{MONO};font-size:11px;letter-spacing:.16em;'
            f'text-transform:uppercase;color:{color};line-height:1.4">{_e(text)}</div>')


def _button(href: str, text: str) -> str:
    return (f'<table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr>'
            f'<td align="center" bgcolor="{INK}" style="background:{INK}">'
            f'<a href="{_e(href)}" style="display:block;padding:16px 20px;font-family:{MONO};font-size:12px;'
            f'letter-spacing:.18em;color:#ffffff;text-decoration:none;text-transform:uppercase">{_e(text)}</a>'
            f'</td></tr></table>')


def _shell(preheader: str, band_label: str, inner: str, unsubscribe_url: str = "") -> str:
    site = _cfg()["site"]
    # Marketing email must carry an unsubscribe link and a postal address (CAN-SPAM).
    legal = ""
    if unsubscribe_url:
        legal = (f'<div style="height:12px;line-height:12px">&nbsp;</div>'
                 f'<div style="font-family:{MONO};font-size:10px;letter-spacing:.1em;line-height:1.8;color:#6B6B6B">'
                 f'{_e(_cfg()["postal"])}<br>You signed up at morroofficial.com. '
                 f'<a href="{_e(unsubscribe_url)}" style="color:#A3A3A3">Unsubscribe</a></div>')
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;700;800&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet">
<title>MORRO</title>
<style>
  @media (max-width:620px) {{
    .px {{ padding-left:24px !important; padding-right:24px !important; }}
    .col {{ display:block !important; width:100% !important; padding:0 0 22px !important; }}
    .h1 {{ font-size:30px !important; }}
  }}
</style></head>
<body style="margin:0;padding:0;background:#F2F2EF;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">{_e(preheader)}&#8202;&#847;&#8202;&#847;&#8202;&#847;&#8202;&#847;&#8202;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#F2F2EF" style="background:#F2F2EF">
<tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff">

<tr><td align="center" bgcolor="{INK}" style="background:{INK};padding:34px 40px 28px" class="px">
  <a href="{site}" style="text-decoration:none"><img src="{site}/brand/email/wordmark-white.png" width="168" alt="MORRO" style="display:block;width:168px;max-width:100%;height:auto;border:0;color:#ffffff;font-family:{SANS};font-size:26px;font-weight:800;letter-spacing:.2em"></a>
  <div style="height:14px;line-height:14px">&nbsp;</div>
  {_label(band_label, "#9A9A9A")}
</td></tr>

<tr><td style="padding:44px 48px 40px" class="px">
{inner}
</td></tr>

<tr><td bgcolor="{INK}" style="background:{INK};padding:30px 40px" class="px" align="center">
  <img src="{site}/brand/email/mark-white.png" width="34" height="34" alt="" style="display:block;width:34px;height:34px;border:0;margin:0 auto 16px">
  {_label("The art of becoming", "#FFFFFF")}
  <div style="height:16px;line-height:16px">&nbsp;</div>
  <div style="font-family:{MONO};font-size:11px;letter-spacing:.14em;line-height:2">
    <a href="https://www.instagram.com/morroxxvl/" style="color:#A3A3A3;text-decoration:none">INSTAGRAM</a>
    <span style="color:#555">&nbsp;&middot;&nbsp;</span>
    <a href="{site}/shipping" style="color:#A3A3A3;text-decoration:none">SHIPPING</a>
    <span style="color:#555">&nbsp;&middot;&nbsp;</span>
    <a href="{site}/returns" style="color:#A3A3A3;text-decoration:none">RETURNS</a>
    <span style="color:#555">&nbsp;&middot;&nbsp;</span>
    <a href="{site}/client-services" style="color:#A3A3A3;text-decoration:none">CONTACT</a>
  </div>
  <div style="height:14px;line-height:14px">&nbsp;</div>
  <div style="font-family:{MONO};font-size:10px;letter-spacing:.14em;color:#6B6B6B">&copy; 2026 MORRO &middot; MORROOFFICIAL.COM</div>{legal}
</td></tr>

</table></td></tr></table></body></html>"""


def _progress(step: int) -> str:
    cells = ""
    for i, name in enumerate(["Confirmed", "Shipped", "Delivered"]):
        on = i < step
        cells += (f'<td width="33%" valign="top" style="padding-right:{6 if i < 2 else 0}px">'
                  f'<div style="height:3px;line-height:3px;font-size:0;background:{INK if on else RULE}">&nbsp;</div>'
                  f'<div style="padding-top:8px">{_label(name, INK if on else "#A3A3A3")}</div></td>')
    return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>{cells}</tr></table>'


def _items(order: dict) -> str:
    site = _cfg()["site"]
    rows = ""
    for i in order.get("items", []):
        img = _abs(site, i.get("image", ""))
        thumb = (f'<img src="{_e(img)}" width="72" height="90" alt="" style="display:block;width:72px;height:90px;object-fit:cover;background:#EDEDEB;border:0">'
                 if img else f'<div style="width:72px;height:90px;background:#EDEDEB"></div>')
        rows += f"""<tr>
<td width="72" valign="top" style="padding:18px 16px 18px 0;border-bottom:1px solid {RULE}">{thumb}</td>
<td valign="top" style="padding:18px 0;border-bottom:1px solid {RULE}">
  <div style="font-family:{SANS};font-size:15px;font-weight:700;color:{INK};line-height:1.35">{_e(i.get('name'))}</div>
  <div style="height:6px;line-height:6px">&nbsp;</div>
  {_label(f"{i.get('color', '')} / {i.get('size', '')} / Qty {i.get('qty', 1)}")}
</td>
<td valign="top" align="right" style="padding:18px 0;border-bottom:1px solid {RULE};font-family:{SANS};font-size:15px;color:{INK};white-space:nowrap">{_money(i.get('price', 0) * i.get('qty', 1))}</td>
</tr>"""
    return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid {INK}">{rows}</table>'


def _totals(order: dict) -> str:
    items_total = sum(i.get("price", 0) * i.get("qty", 1) for i in order.get("items", []))
    ship = order.get("shipping_fee")
    line = lambda k, v, bold=False: (  # noqa: E731
        f'<tr><td style="padding:{14 if bold else 6}px 0 0;font-family:{SANS};font-size:{16 if bold else 14}px;'
        f'color:{INK if bold else MUTED};font-weight:{800 if bold else 400}">{k}</td>'
        f'<td align="right" style="padding:{14 if bold else 6}px 0 0;font-family:{SANS};font-size:{16 if bold else 14}px;'
        f'color:{INK};font-weight:{800 if bold else 400}">{v}</td></tr>')
    return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px">'
            f'{line("Subtotal", _money(items_total))}'
            f'{line(_e(order.get("shipping_method") or "Shipping"), _money(ship) if ship else "Free")}'
            f'{line("Total", _money(order.get("amount")) + " USD", True)}</table>')


def _address(order: dict) -> str:
    s = order.get("shipping") or {}
    a = s.get("address") or {}
    lines = [s.get("name") or order.get("customer_name"), a.get("line1"), a.get("line2"),
             " ".join(x for x in [a.get("city"), a.get("state"), a.get("postal_code")] if x), a.get("country")]
    return "<br>".join(_e(x) for x in lines if x)


def _two_col(left_label, left_html, right_label, right_html) -> str:
    cell = lambda lbl, body, pad: (  # noqa: E731
        f'<td class="col" width="50%" valign="top" style="padding:0 {pad}px 0 0">{_label(lbl)}'
        f'<div style="height:8px;line-height:8px">&nbsp;</div>'
        f'<div style="font-family:{SANS};font-size:14px;line-height:1.6;color:{INK}">{body}</div></td>')
    return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:34px"><tr>'
            f'{cell(left_label, left_html, 20)}{cell(right_label, right_html, 0)}</tr></table>')


def _date(iso: str) -> str:
    from datetime import datetime
    try:
        return datetime.fromisoformat(iso.replace("Z", "+00:00")).strftime("%b %-d, %Y")
    except (ValueError, AttributeError):
        return ""


def customer_receipt(order: dict) -> tuple:
    site = _cfg()["site"]
    num = order.get("order_number", "")
    first = (order.get("customer_name") or "").split(" ")[0]
    card = order.get("payment_method") or {}
    pay = (f"{_e(card.get('brand', '').title())} &middot;&middot;&middot;&middot; {_e(card.get('last4'))}"
           if card.get("last4") else "Paid securely with Stripe")
    inner = f"""
<div class="h1" style="font-family:{SANS};font-size:34px;font-weight:800;line-height:1.02;letter-spacing:-.01em;color:{INK};text-transform:uppercase">Welcome to the becoming{', ' + _e(first) if first else ''}.</div>
<div style="height:16px;line-height:16px">&nbsp;</div>
<div style="font-family:{SANS};font-size:15px;line-height:1.65;color:#444">Your order is confirmed and being packed by hand. We'll email you again with tracking the moment it ships.</div>
<div style="height:22px;line-height:22px">&nbsp;</div>
{_label(f"Order {num}  ·  {_date(order.get('paid_at') or order.get('created_at', ''))}", INK)}
<div style="height:26px;line-height:26px">&nbsp;</div>
{_progress(1)}
<div style="height:34px;line-height:34px">&nbsp;</div>
{_items(order)}
{_totals(order)}
{_two_col("Shipping to", _address(order), "Payment", pay)}
<div style="height:38px;line-height:38px">&nbsp;</div>
{_button(site + "/lookbook", "Explore the lookbook")}
<div style="height:26px;line-height:26px">&nbsp;</div>
<div style="font-family:{SANS};font-size:13px;line-height:1.6;color:{MUTED};text-align:center">Questions about your order? Reply to this email and we'll get back to you within 24 hours.</div>
"""
    return (f"Order {num} confirmed — welcome to the becoming",
            _shell(f"Order {num} is confirmed. We'll send tracking when it ships.", "Order confirmed", inner))


def owner_new_order(order: dict) -> tuple:
    site = _cfg()["site"]
    num = order.get("order_number", "")
    contact = "<br>".join(_e(x) for x in [order.get("customer_name"), order.get("customer_email"), order.get("customer_phone")] if x)
    inner = f"""
{_label(f"Order {num}", INK)}
<div style="height:12px;line-height:12px">&nbsp;</div>
<div class="h1" style="font-family:{SANS};font-size:34px;font-weight:800;line-height:1.02;color:{INK};text-transform:uppercase">New order &middot; {_money(order.get('amount'))}</div>
<div style="height:14px;line-height:14px">&nbsp;</div>
<div style="font-family:{SANS};font-size:15px;line-height:1.65;color:#444">Paid and ready to pack. Ship it within 2–4 business days.</div>
<div style="height:30px;line-height:30px">&nbsp;</div>
{_items(order)}
{_totals(order)}
{_two_col("Ship to", _address(order), "Customer", contact)}
<div style="height:38px;line-height:38px">&nbsp;</div>
{_button(site + "/admin?tab=orders&order=" + str(order.get("_id", "")), "Open in Studio")}
"""
    return (f"New order {num} — {_money(order.get('amount'))}",
            _shell(f"{order.get('customer_name', 'A customer')} ordered {len(order.get('items', []))} item(s).", "New order", inner))


def owner_contact(msg: dict) -> tuple:
    inner = f"""
{_label(msg.get("subject") or "General", INK)}
<div style="height:12px;line-height:12px">&nbsp;</div>
<div class="h1" style="font-family:{SANS};font-size:30px;font-weight:800;line-height:1.05;color:{INK};text-transform:uppercase">Message from {_e(msg.get('name'))}</div>
<div style="height:10px;line-height:10px">&nbsp;</div>
<div style="font-family:{SANS};font-size:14px;color:{MUTED}">{_e(msg.get('email'))}</div>
<div style="height:28px;line-height:28px">&nbsp;</div>
<div style="border-left:2px solid {INK};padding:4px 0 4px 18px;font-family:{SANS};font-size:15px;line-height:1.7;color:{INK};white-space:pre-wrap">{_e(msg.get('message'))}</div>
<div style="height:30px;line-height:30px">&nbsp;</div>
<div style="font-family:{SANS};font-size:13px;line-height:1.6;color:{MUTED}">Reply to this email to answer {_e((msg.get('name') or '').split(' ')[0]) or 'them'} directly.</div>
"""
    return (f"Website message from {msg.get('name')}",
            _shell((msg.get("message") or "")[:90], "Client services", inner))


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


def welcome_email(sub: dict) -> tuple:
    site = _cfg()["site"]
    unsub = f"{site}/unsubscribe?t={sub.get('token', '')}"
    texts = sub.get("sms_status") in ("pending", "subscribed")
    sms_note = (f'<div style="height:14px;line-height:14px">&nbsp;</div>'
                f'<div style="font-family:{SANS};font-size:15px;line-height:1.7;color:{INK}">'
                f'Texts are on for your number too. Reply STOP to any text to turn them off.</div>') if texts else ""
    inner = f"""
{_label("Inner circle")}
<div style="height:14px;line-height:14px">&nbsp;</div>
<div class="h1" style="font-family:{SANS};font-size:38px;font-weight:800;line-height:1;letter-spacing:-.01em;color:{INK};text-transform:uppercase">You're in.</div>
<div style="height:22px;line-height:22px">&nbsp;</div>
<div style="font-family:{SANS};font-size:15px;line-height:1.7;color:{INK}">
You'll hear from MORRO OFFICIAL first: restock alerts when sizes come back, and the occasional piece of news. Nothing else.
</div>
{sms_note}
<div style="height:30px;line-height:30px">&nbsp;</div>
{_button(site + "/lookbook", "See the lookbook")}
<div style="height:24px;line-height:24px">&nbsp;</div>
<div style="font-family:{SANS};font-size:13px;line-height:1.6;color:{MUTED}">Tip: move this email to your Primary inbox so our emails don't land in Promotions.</div>
"""
    return ("You're in — MORRO OFFICIAL", _shell("Restock alerts and news from MORRO OFFICIAL.",
                                        "Welcome", inner, unsubscribe_url=unsub))


async def welcome(sub: dict):
    cfg = _cfg()
    subject, body = welcome_email(sub)
    one_click = f"{cfg['api']}/api/unsubscribe/one-click?t={sub.get('token', '')}"
    await send_email(sub.get("email", ""), subject, body, reply_to=cfg["owner"], headers={
        "List-Unsubscribe": f"<{one_click}>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    })


# ---------- Shipping ----------

CARRIERS = {
    "usps": ("USPS", "https://tools.usps.com/go/TrackConfirmAction?tLabels={}"),
    "ups": ("UPS", "https://www.ups.com/track?tracknum={}"),
    "fedex": ("FedEx", "https://www.fedex.com/fedextrack/?trknbr={}"),
    "dhl": ("DHL", "https://www.dhl.com/us-en/home/tracking/tracking-express.html?submit=1&tracking-id={}"),
}


def tracking_url(carrier: str, number: str) -> str:
    c = CARRIERS.get((carrier or "").lower())
    return c[1].format(number) if c and number else ""


def shipped_email(order: dict) -> tuple:
    num = order.get("order_number", "")
    first = (order.get("customer_name") or "").split(" ")[0]
    t = order.get("tracking") or {}
    carrier = CARRIERS.get((t.get("carrier") or "").lower(), (t.get("carrier") or "", ""))[0]
    url = tracking_url(t.get("carrier"), t.get("number"))
    track = (f'{_e(carrier)} &middot; {_e(t.get("number"))}' if t.get("number") else "Tracking to follow")
    inner = f"""
<div class="h1" style="font-family:{SANS};font-size:34px;font-weight:800;line-height:1.02;letter-spacing:-.01em;color:{INK};text-transform:uppercase">It's on the way{', ' + _e(first) if first else ''}.</div>
<div style="height:16px;line-height:16px">&nbsp;</div>
<div style="font-family:{SANS};font-size:15px;line-height:1.65;color:#444">Your order has left the studio. Most orders arrive in 3–7 business days.</div>
<div style="height:22px;line-height:22px">&nbsp;</div>
{_label(f"Order {num}", INK)}
<div style="height:26px;line-height:26px">&nbsp;</div>
{_progress(2)}
<div style="height:34px;line-height:34px">&nbsp;</div>
{_items(order)}
{_two_col("Shipping to", _address(order), "Tracking", track)}
<div style="height:38px;line-height:38px">&nbsp;</div>
{_button(url, "Track your order") if url else ""}
<div style="height:26px;line-height:26px">&nbsp;</div>
<div style="font-family:{SANS};font-size:13px;line-height:1.6;color:{MUTED};text-align:center">Questions? Reply to this email and we'll get back to you within 24 hours.</div>
"""
    return (f"Order {num} has shipped", _shell(f"Order {num} is on the way.", "Shipped", inner))


async def order_shipped(order: dict) -> bool:
    subject, body = shipped_email(order)
    return await send_email(order.get("customer_email", ""), subject, body, reply_to=_cfg()["owner"])


# ---------- Drop campaigns ----------

def _paragraphs(text: str) -> str:
    out = ""
    for para in (text or "").split("\n\n"):
        if para.strip():
            out += (f'<div style="font-family:{SANS};font-size:15px;line-height:1.7;color:{INK};margin:0 0 14px">'
                    f'{_e(para.strip()).replace(chr(10), "<br>")}</div>')
    return out


def _product_grid(products: list) -> str:
    site = _cfg()["site"]
    if not products:
        return ""
    cells, rows = [], ""
    for p in products[:4]:
        img = _abs(site, (p.get("images") or [""])[0])
        href = f"{site}/product/{p.get('slug', '')}"
        cells.append(
            f'<td class="col" width="50%" valign="top" style="padding:0 6px 18px">'
            f'<a href="{_e(href)}" style="text-decoration:none;color:{INK}">'
            f'<img src="{_e(img)}" width="246" alt="{_e(p.get("name"))}" style="display:block;width:100%;height:auto;background:#EDEDEB;border:0">'
            f'<div style="height:10px;line-height:10px">&nbsp;</div>'
            f'<div style="font-family:{SANS};font-size:14px;font-weight:700;color:{INK}">{_e(p.get("name"))}</div>'
            f'{_label(_money(p.get("price")))}'
            + (f'<s style="font-family:{SANS};font-size:12px;color:#777777">{_money(p["compare_at"])}</s>' if p.get("compare_at") else "")
            + '</a></td>')
    for i in range(0, len(cells), 2):
        pair = cells[i:i + 2] + ([] if len(cells[i:i + 2]) == 2 else ['<td class="col" width="50%"></td>'])
        rows += f"<tr>{''.join(pair)}</tr>"
    return (f'<div style="height:26px;line-height:26px">&nbsp;</div>'
            f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -6px">{rows}</table>')


def campaign_html(c: dict, products: list, unsubscribe_url: str) -> str:
    site = _cfg()["site"]
    hero = _abs(site, c.get("image") or "")
    hero_html = (f'<img src="{_e(hero)}" width="504" alt="" style="display:block;width:100%;height:auto;border:0;background:#EDEDEB">'
                 f'<div style="height:30px;line-height:30px">&nbsp;</div>') if hero else ""
    btn_url = c.get("button_url") or site
    if btn_url.startswith("/"):
        btn_url = site + btn_url
    inner = f"""
{hero_html}
{_label(c.get("eyebrow") or "Inner circle")}
<div style="height:14px;line-height:14px">&nbsp;</div>
<div class="h1" style="font-family:{SANS};font-size:36px;font-weight:800;line-height:1.02;letter-spacing:-.01em;color:{INK};text-transform:uppercase">{_e(c.get("headline"))}</div>
<div style="height:20px;line-height:20px">&nbsp;</div>
{_paragraphs(c.get("body"))}
{_product_grid(products)}
<div style="height:16px;line-height:16px">&nbsp;</div>
{_button(btn_url, c.get("button_text") or "Shop now")}
"""
    return _shell(c.get("preheader") or c.get("headline") or "", c.get("band") or "The Inner Circle", inner,
                  unsubscribe_url=unsubscribe_url or f"{site}/unsubscribe")


def unsubscribe_links(token: str) -> tuple:
    cfg = _cfg()
    return (f"{cfg['site']}/unsubscribe?t={token}",
            f"{cfg['api']}/api/unsubscribe/one-click?t={token}")


def _post_batch(batch: list, key: str) -> tuple:
    """Returns (status, message). Status 0 means we never got an answer."""
    req = urllib.request.Request(
        RESEND_URL + "/batch",
        data=json.dumps(batch).encode(),
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json", "User-Agent": "morro-api/1.0"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, ""
    except urllib.error.HTTPError as e:
        try:
            message = json.loads(e.read().decode()).get("message", "")
        except Exception:  # noqa: BLE001
            message = ""
        logger.error("Batch email refused: %s %s", e.code, message)
        return e.code, message
    except Exception as e:  # noqa: BLE001
        logger.error("Batch email failed: %s", e)
        return 0, ""


def _send_group(group: list, key: str, pause: float = 0.6) -> tuple:
    """Resend refuses a whole batch over one bad address, so a refused batch is split in half
    until the bad address is on its own. Everyone else still gets the email.
    Only a refusal (400/422) is retried: it means nothing was sent, so no one gets two.
    Returns (sent, refused addresses, reason to stop)."""
    status, message = _post_batch(group, key)
    if 200 <= status < 300:
        return len(group), [], ""
    if status in (400, 422):
        if len(group) == 1:
            return 0, [group[0]["to"][0]], ""
        mid = len(group) // 2
        time.sleep(pause)
        sent, bad, stop = _send_group(group[:mid], key, pause)
        if stop:
            return sent, bad, stop
        time.sleep(pause)
        more, bad2, stop = _send_group(group[mid:], key, pause)
        return sent + more, bad + bad2, stop
    if status == 429:
        return 0, [], "Resend's sending limit was reached (100 emails a day on the free plan)."
    return 0, [], f"Resend didn't accept the send{': ' + message if message else '. Try again in a few minutes'}."


async def send_campaign(c: dict, products: list, recipients: list) -> dict:
    """recipients: [{"email", "token"}]. Sends in batches of 100, about two batches a second."""
    cfg = _cfg()
    if not cfg["key"]:
        return {"sent": 0, "failed": len(recipients), "error": "Email isn't connected (RESEND_API_KEY missing)."}
    sent, refused, stop = 0, [], ""
    for i in range(0, len(recipients), 100):
        batch = []
        for r in recipients[i:i + 100]:
            page, one_click = unsubscribe_links(r["token"])
            item = {
                "from": cfg["sender"], "to": [r["email"]], "subject": c.get("subject") or c.get("headline"),
                "html": campaign_html(c, products, page),
                "headers": {"List-Unsubscribe": f"<{one_click}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"},
            }
            if cfg["owner"]:
                item["reply_to"] = cfg["owner"]
            batch.append(item)
        ok, bad, stop = await asyncio.to_thread(_send_group, batch, cfg["key"])
        sent += ok
        refused += bad
        await _count(ok)
        if stop:
            break
        await asyncio.sleep(0.6)
    out = {"sent": sent, "failed": len(recipients) - sent, "refused": refused}
    if stop:
        out["error"] = stop
    elif refused and not sent:
        out["error"] = "Resend refused every address in this send."
    return out


# ---------- Automations ----------

async def owner_note(title: str, lines: list, button: str, path: str) -> bool:
    """A short note to the owner: low stock, something to approve, texts approved."""
    cfg = _cfg()
    if not cfg["owner"]:
        return False
    inner = f"""
{_label("Studio", INK)}
<div style="height:12px;line-height:12px">&nbsp;</div>
<div class="h1" style="font-family:{SANS};font-size:30px;font-weight:800;line-height:1.05;color:{INK};text-transform:uppercase">{_e(title)}</div>
<div style="height:18px;line-height:18px">&nbsp;</div>
{"".join(f'<div style="font-family:{SANS};font-size:15px;line-height:1.65;color:#444">{_e(x)}</div>' for x in lines)}
<div style="height:30px;line-height:30px">&nbsp;</div>
{_button(cfg["site"] + path, button)}
"""
    return await send_email(cfg["owner"], title, _shell(lines[0] if lines else title, "Studio", inner))


async def checkout_reminder(sub: dict, order: dict) -> bool:
    page, one_click = unsubscribe_links(sub.get("token", ""))
    slug = order.get("slug")
    c = {"headline": "You left this behind", "eyebrow": "Your bag", "button_text": "Finish checking out",
         "button_url": f"/product/{slug}" if slug else "/shop", "preheader": "It's still available in your size.",
         "body": "You were almost done. " + ", ".join(f"{i['name']} in {i['size']}" for i in order.get("items", []))
                 + " is still available, but we don't hold sizes."}
    return await send_email(sub["email"], "You left something behind", campaign_html(c, order.get("products", []), page), headers={
        "List-Unsubscribe": f"<{one_click}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"})


# ---------- Studio sign-in alerts ----------

def _device(ua: str) -> str:
    ua = ua or ""
    os_ = next((n for k, n in (("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android"),
                               ("Mac OS", "Mac"), ("Windows", "Windows"), ("Linux", "Linux")) if k in ua), "")
    br = next((n for k, n in (("Edg/", "Edge"), ("CriOS", "Chrome"), ("Chrome", "Chrome"),
                              ("Firefox", "Firefox"), ("Safari", "Safari")) if k in ua), "")
    return " · ".join(x for x in (br, os_) if x) or "Unknown device"


def _ny_time(iso: str) -> str:
    from datetime import datetime
    from zoneinfo import ZoneInfo
    try:
        d = datetime.fromisoformat(iso).astimezone(ZoneInfo("America/New_York"))
        return d.strftime("%a %b %-d, %-I:%M %p %Z")
    except (ValueError, TypeError):
        return iso or ""


SECURITY_COPY = {
    "signin": ("New sign-in to MORRO OFFICIAL", "Someone just signed in to your store's Studio.",
               "If this was you, there's nothing to do. If not, sign in and change your password "
               "right away; that also signs out every other device."),
    "newdevice": ("New device signed in to MORRO OFFICIAL", "A new device just signed in to your store's Studio.",
                  "It used the emailed code, so it was probably you. If not, sign in and change your "
                  "password right away; that also signs out every other device."),
    "password": ("Your Studio password was changed", "The password for MORRO OFFICIAL was just changed.",
                 "All other devices were signed out. If you didn't do this, reply to this email "
                 "or contact your web developer immediately."),
    "locked": ("Studio sign-in paused after wrong passwords", "Someone typed the wrong password 5 times.",
               "Sign-in is paused for 15 minutes. If this wasn't you, nobody got in, but consider "
               "changing your password to something longer."),
}


def security_email(kind: str, info: dict) -> tuple:
    subject, headline, advice = SECURITY_COPY[kind]
    rows = "".join(
        f'<tr><td style="padding:8px 0;border-top:1px solid {RULE};font-family:{MONO};font-size:11px;'
        f'letter-spacing:.12em;color:{MUTED};text-transform:uppercase;width:110px">{k}</td>'
        f'<td style="padding:8px 0;border-top:1px solid {RULE};font-family:{SANS};font-size:14px;color:{INK}">{_e(v)}</td></tr>'
        for k, v in (("When", _ny_time(info.get("at", ""))), ("Device", _device(info.get("ua", ""))),
                     ("Network", info.get("ip") or "unknown")))
    site = _cfg()["site"]
    inner = f"""
{_label("Security", INK)}
<div style="height:12px;line-height:12px">&nbsp;</div>
<div class="h1" style="font-family:{SANS};font-size:28px;font-weight:800;line-height:1.08;color:{INK};text-transform:uppercase">{_e(headline)}</div>
<div style="height:22px;line-height:22px">&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{rows}</table>
<div style="height:22px;line-height:22px">&nbsp;</div>
<div style="font-family:{SANS};font-size:14px;line-height:1.7;color:{INK}">{_e(advice)}</div>
<div style="height:26px;line-height:26px">&nbsp;</div>
{_button(site + "/admin?tab=account", "Open Studio account")}
"""
    return subject, _shell(headline, "MORRO OFFICIAL", inner)


async def security_alert(email: str, kind: str, info: dict) -> bool:
    try:
        subject, body = security_email(kind, info)
        return await send_email(email, subject, body)
    except Exception:  # an alert must never break sign-in
        logger.exception("Security alert failed")
        return False


def code_email(code: str, info: dict) -> tuple:
    digits = "".join(
        f'<td style="padding:0 3px"><div style="width:40px;height:52px;line-height:52px;border:1px solid {INK};'
        f'font-family:{MONO};font-size:26px;font-weight:600;color:{INK};text-align:center">{c}</div></td>' for c in code)
    inner = f"""
{_label("Sign-in code", INK)}
<div style="height:12px;line-height:12px">&nbsp;</div>
<div class="h1" style="font-family:{SANS};font-size:28px;font-weight:800;line-height:1.08;color:{INK};text-transform:uppercase">Your code for MORRO OFFICIAL</div>
<div style="height:24px;line-height:24px">&nbsp;</div>
<table role="presentation" cellpadding="0" cellspacing="0"><tr>{digits}</tr></table>
<div style="height:24px;line-height:24px">&nbsp;</div>
<div style="font-family:{SANS};font-size:14px;line-height:1.7;color:{INK}">Type this on the sign-in page. It works once and expires in 10 minutes.</div>
<div style="height:14px;line-height:14px">&nbsp;</div>
<div style="font-family:{SANS};font-size:13px;line-height:1.7;color:{MUTED}">Requested from {_e(_device(info.get("ua", "")))} · {_e(_ny_time(info.get("at", "")))}.<br>
Didn't try to sign in? Someone has your password. Change it in Studio → Account, and don't share this code with anyone.</div>
"""
    return f"{code} is your MORRO OFFICIAL code", _shell(f"Your sign-in code: {code}", "MORRO OFFICIAL", inner)


async def login_code(email: str, code: str, info: dict) -> bool:
    subject, body = code_email(code, info)
    return await send_email(email, subject, body)
