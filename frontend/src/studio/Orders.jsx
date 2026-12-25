import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/store";
import { thumb } from "@/lib/img";
import { Title, Label, Tabs, Pill, Notice, Empty, Toggle, field, area, money, when, errText } from "./ui";

const CARRIERS = [["usps", "USPS"], ["ups", "UPS"], ["fedex", "FEDEX"], ["dhl", "DHL"], ["other", "OTHER"]];

function statusPill(o) {
  if (o.payment_status === "refunded") return <Pill>REFUNDED</Pill>;
  if (o.fulfillment_status === "shipped") return <Pill>SHIPPED</Pill>;
  return <Pill dark>TO SHIP</Pill>;
}

function addressLines(o) {
  const s = o.shipping || {};
  const a = s.address || {};
  return [s.name || o.customer_name, a.line1, a.line2, [a.city, a.state, a.postal_code].filter(Boolean).join(" "), a.country].filter(Boolean);
}

function esc(v) {
  return String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function printSlips(orders, w = window.open("", "_blank")) {
  const slips = orders.map((o) => `
    <section>
      <header><b>MORRO</b><span>${esc(o.order_number)} · ${esc(new Date(o.paid_at || o.created_at).toLocaleDateString())}</span></header>
      <div class="cols">
        <div><small>SHIP TO</small><p>${addressLines(o).map(esc).join("<br>")}</p></div>
        <div><small>CUSTOMER</small><p>${[o.customer_email, o.customer_phone].filter(Boolean).map(esc).join("<br>")}</p></div>
      </div>
      <table>${(o.items || []).map((i) => `<tr><td>☐</td><td>${esc(i.name)}</td><td>${esc(i.color)} / ${esc(i.size)}</td><td>×${esc(i.qty)}</td></tr>`).join("")}</table>
      ${o.note ? `<p class="note">NOTE: ${esc(o.note)}</p>` : ""}
      <footer>Thank you for being part of the becoming. — MORRO · morroofficial.com</footer>
    </section>`).join("");
  if (!w) return;
  w.document.write(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Packing slips</title><style>
    body{font-family:Helvetica,Arial,sans-serif;color:#111;margin:0}
    section{padding:48px;page-break-after:always}
    header{display:flex;justify-content:space-between;border-bottom:2px solid #111;padding-bottom:12px;letter-spacing:.2em;font-size:13px}
    header b{font-size:22px;letter-spacing:.3em}
    .cols{display:flex;gap:40px;margin:28px 0}
    small{font-size:10px;letter-spacing:.16em;color:#666}
    p{font-size:14px;line-height:1.6;margin:6px 0}
    table{width:100%;border-collapse:collapse;font-size:14px}
    td{padding:12px 6px;border-bottom:1px solid #ddd}
    .note{margin-top:20px;font-size:13px}
    footer{margin-top:40px;font-size:11px;letter-spacing:.12em;color:#666}
  </style>${slips}<script>window.onload=()=>window.print()</script>`);
  w.document.close();
}

function OrderDetail({ id, onBack, onChanged }) {
  const [o, setO] = useState(null);
  const [ship, setShip] = useState({ carrier: "usps", number: "", notify_customer: true });
  const [refund, setRefund] = useState({ open: false, amount: "", reason: "" });
  const [note, setNote] = useState("");
  useEffect(() => { window.scrollTo(0, 0); }, [id]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const { data } = await api.get(`/admin/orders/${id}`);
    setO(data);
    setNote(data.note || "");
    if (data.tracking) setShip((s) => ({ ...s, carrier: data.tracking.carrier || "usps", number: data.tracking.number || "" }));
  }, [id]);
  useEffect(() => { load().catch(() => setMsg("Couldn't load this order.")); }, [load]);

  const act = async (name, fn, done) => {
    setBusy(name); setMsg("");
    try { const r = await fn(); setMsg(done(r)); await load(); onChanged(); } catch (e) { setMsg(errText(e)); } finally { setBusy(""); }
  };

  if (!o) return <p className="t-mono-xs" style={{ color: "var(--muted)" }}>{msg || "LOADING…"}</p>;
  const shipped = o.fulfillment_status === "shipped";
  const left = Math.max(0, (o.amount || 0) - (o.refunded_amount || 0));
  const canRefund = ["paid", "partially_refunded"].includes(o.payment_status) && left > 0;
  const lines = addressLines(o);

  return (
    <div data-testid="order-detail">
      <button type="button" className="tap t-mono-xs mb-[18px]" onClick={onBack}>← ALL ORDERS</button>
      <Title action={<button type="button" className="tap t-mono-xs shrink-0" style={{ textDecoration: "underline" }} onClick={() => printSlips([o])}>PRINT PACKING SLIP</button>}>
        {o.order_number}
      </Title>
      <div className="flex flex-wrap gap-[10px] items-center mb-[24px]">
        {statusPill(o)}
        <span className="t-mono-xs" style={{ color: "var(--muted)" }}>PAID {when(o.paid_at)} · {money(o.amount)}{o.refunded_amount ? ` · REFUNDED ${money(o.refunded_amount)}` : ""}</span>
      </div>
      {msg && <Notice>{msg}</Notice>}

      <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-[36px]">
        <div>
          {(o.items || []).map((i, n) => (
            <div key={n} className="flex gap-[14px] py-[14px]" style={{ borderTop: "1px solid var(--hairline)" }}>
              <div className="shrink-0" style={{ width: 56, height: 70, background: "var(--flatlay)" }}>
                {i.image && <img src={thumb(i.image)} alt="" className="w-full h-full object-cover" />}
              </div>
              <div className="flex-1">
                <p className="t-mono-sm">{i.name}</p>
                <p className="t-mono-xs mt-[4px]" style={{ color: "var(--muted)" }}>{i.color} / SIZE {i.size} / QTY {i.qty}</p>
              </div>
              <p className="t-mono-sm">{money(i.price * i.qty)}</p>
            </div>
          ))}
          <div className="py-[14px] flex justify-between gap-[14px]" style={{ borderTop: "1px solid var(--ink)" }}>
            <span className="t-mono-xs" style={{ color: "var(--muted)" }}>{(o.shipping_method || "SHIPPING").toUpperCase()} {o.shipping_fee ? money(o.shipping_fee) : "FREE"} · {o.payment_method ? `${o.payment_method.brand.toUpperCase()} ···· ${o.payment_method.last4}` : "STRIPE"}</span>
            <span className="t-mono-sm whitespace-nowrap">TOTAL {money(o.amount)}</span>
          </div>

          <div className="mt-[30px] p-[20px]" style={{ background: "var(--studio)" }} data-testid="ship-box">
            <p className="t-mono-sm mb-[14px]">{shipped ? "SHIPPED" : "MARK AS SHIPPED"}</p>
            <div className="grid grid-cols-[104px_minmax(0,1fr)] md:grid-cols-[120px_1fr] gap-[10px]">
              <select className="t-mono-sm outline-none" style={field} value={ship.carrier} onChange={(e) => setShip({ ...ship, carrier: e.target.value })} aria-label="Carrier">
                {CARRIERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <input className="t-mono-sm outline-none" style={field} placeholder="TRACKING NUMBER" value={ship.number}
                onChange={(e) => setShip({ ...ship, number: e.target.value })} data-testid="tracking-input" />
            </div>
            <Toggle on={ship.notify_customer} onChange={(v) => setShip({ ...ship, notify_customer: v })}
              label="EMAIL THE CUSTOMER" hint={`Sends "your order has shipped" with the tracking link to ${o.customer_email || "the customer"}.`} />
            <div className="flex flex-wrap items-center gap-[16px] mt-[6px]">
              <button type="button" className="btn-primary" style={{ height: 46, padding: "0 26px" }} disabled={!!busy} data-testid="ship-button"
                onClick={() => act("ship", () => api.post(`/admin/orders/${o.id}/ship`, ship),
                  ({ data }) => data.emailed ? "Marked shipped. The customer has the tracking email." : "Marked shipped.")}>
                {busy === "ship" ? "SAVING…" : shipped ? "UPDATE TRACKING" : "MARK SHIPPED"}
              </button>
              {o.tracking_url && <a href={o.tracking_url} target="_blank" rel="noreferrer" className="tap t-mono-xs" style={{ textDecoration: "underline" }}>TRACK ↗</a>}
              {shipped && <button type="button" className="tap t-mono-xs" style={{ color: "var(--muted)" }}
                onClick={() => act("unship", () => api.post(`/admin/orders/${o.id}/unship`), () => "Moved back to To ship.")}>UNDO SHIPPED</button>}
            </div>
            {o.shipped_at && <p className="t-mono-xs mt-[12px]" style={{ color: "var(--muted)" }}>SHIPPED {when(o.shipped_at)}{o.shipped_email_at ? " · CUSTOMER EMAILED" : ""}</p>}
          </div>
        </div>

        <div>
          <Label>CUSTOMER</Label>
          <p className="t-body mb-[4px]" style={{ fontSize: 15 }}>{o.customer_name}</p>
          <p className="t-mono-xs" style={{ lineHeight: 1.8, overflowWrap: "anywhere" }}>
            <a href={`mailto:${o.customer_email}`} style={{ textDecoration: "underline" }}>{o.customer_email}</a>
            {o.customer_phone && <><br />{o.customer_phone}</>}
            <br /><span style={{ color: "var(--muted)" }}>{o.customer_orders > 1 ? `${o.customer_orders} ORDERS — RETURNING CUSTOMER` : "FIRST ORDER"}</span>
          </p>

          <div className="mt-[24px]">
            <Label>SHIP TO</Label>
            <p className="t-body" style={{ fontSize: 15, lineHeight: 1.6 }}>{lines.map((l) => <span key={l}>{l}<br /></span>)}</p>
            <button type="button" className="tap t-mono-xs mt-[6px]" style={{ textDecoration: "underline" }}
              onClick={() => { navigator.clipboard?.writeText(lines.join("\n")); setMsg("Address copied."); }}>COPY ADDRESS</button>
          </div>

          <div className="mt-[24px]">
            <Label hint="only you see this">NOTES</Label>
            <textarea className="t-body outline-none" style={{ ...area, height: 90, fontSize: 14 }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Gift wrap, sizing swap, anything to remember" />
            {note !== (o.note || "") && (
              <button type="button" className="tap t-mono-xs mt-[8px]" style={{ textDecoration: "underline" }}
                onClick={() => act("note", () => api.put(`/admin/orders/${o.id}/note`, { note }), () => "Note saved.")}>SAVE NOTE</button>
            )}
          </div>

          <div className="mt-[28px] pt-[18px]" style={{ borderTop: "1px solid var(--hairline)" }}>
            {(o.refunds || []).map((r) => (
              <p key={r.id} className="t-mono-xs mb-[6px]" style={{ color: "var(--muted)" }}>REFUNDED {money(r.amount)} · {when(r.at)}{r.reason ? ` · ${r.reason}` : ""}</p>
            ))}
            {canRefund && !refund.open && (
              <button type="button" className="tap t-mono-xs" style={{ color: "var(--muted)", textDecoration: "underline" }} onClick={() => setRefund({ ...refund, open: true })}>REFUND…</button>
            )}
            {canRefund && refund.open && (
              <div data-testid="refund-box">
                <Label hint={`up to ${money(left)}`}>REFUND AMOUNT</Label>
                <input type="number" step="0.01" min="0.01" max={left} className="t-mono-sm outline-none mb-[8px]" style={field}
                  placeholder={`${left.toFixed(2)} (FULL)`} value={refund.amount} onChange={(e) => setRefund({ ...refund, amount: e.target.value })} />
                <input className="t-mono-sm outline-none mb-[10px]" style={field} placeholder="REASON (OPTIONAL)" value={refund.reason}
                  onChange={(e) => setRefund({ ...refund, reason: e.target.value })} />
                <div className="flex gap-[14px] items-center">
                  <button type="button" className="btn-secondary" style={{ height: 42, padding: "0 18px", fontSize: 12 }} disabled={!!busy}
                    onClick={() => {
                      const amt = refund.amount ? Number(refund.amount) : left;
                      if (!window.confirm(`Refund ${money(amt)} to ${o.customer_name || "the customer"}? The money goes back to their card through Stripe in 5–10 days. This can't be undone.`)) return;
                      act("refund", () => api.post(`/admin/orders/${o.id}/refund`, { amount: refund.amount ? Number(refund.amount) : null, reason: refund.reason }),
                        () => { setRefund({ open: false, amount: "", reason: "" }); return `Refunded ${money(amt)}.`; });
                    }}>{busy === "refund" ? "REFUNDING…" : "REFUND"}</button>
                  <button type="button" className="tap t-mono-xs" onClick={() => setRefund({ open: false, amount: "", reason: "" })}>CANCEL</button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Orders({ handoff, refreshBadge }) {
  const [status, setStatus] = useState("to_ship");
  const [q, setQ] = useState("");
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(() => handoff?.order || new URLSearchParams(window.location.search).get("order"));
  const [picked, setPicked] = useState([]);
  const spot = useRef(0); // where the list was, to come back to

  const load = useCallback(() => api.get("/admin/orders", { params: { status, q } }).then(({ data: d }) => setData(d)), [status, q]);
  useEffect(() => { const t = setTimeout(() => load().catch(() => setData({ items: [], counts: {} })), 200); return () => clearTimeout(t); }, [load]);
  useEffect(() => {
    // First visit: if nothing needs shipping, show everything instead of an empty tab.
    if (data && status === "to_ship" && !q && data.counts?.to_ship === 0 && data.counts?.all > 0) setStatus("all");
  }, [data, status, q]);

  const exportCsv = async () => {
    const res = await api.get("/admin/orders/export", { params: { status }, responseType: "blob" });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement("a");
    a.href = url; a.download = `morro-orders-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    URL.revokeObjectURL(url);
  };
  const slips = async () => {
    const w = window.open("", "_blank"); // straight from the tap, or iPhones block it
    try {
      const { data: docs } = await api.post("/admin/orders/packing-slips", { ids: picked });
      printSlips(docs, w);
    } catch {
      w?.close();
      window.alert("Couldn't load the packing slips. Try again.");
    }
  };

  if (open) {
    return <OrderDetail id={open} onBack={() => { setOpen(null); load(); requestAnimationFrame(() => window.scrollTo(0, spot.current)); }} onChanged={() => { load(); refreshBadge(); }} />;
  }

  const c = data?.counts || {};
  return (
    <div data-testid="studio-orders">
      <Title action={<button type="button" className="tap t-mono-xs shrink-0" style={{ textDecoration: "underline" }} onClick={exportCsv}>EXPORT CSV</button>}>ORDERS</Title>
      <Tabs value={status} onChange={(v) => { setStatus(v); setPicked([]); }}
        items={[["to_ship", "TO SHIP", c.to_ship], ["shipped", "SHIPPED", c.shipped], ["refunded", "REFUNDED", c.refunded], ["all", "ALL", c.all]]} />
      <div className="flex flex-col md:flex-row gap-[12px] mb-[16px]">
        <input className="t-mono-sm outline-none shrink-0 md:shrink md:flex-1" style={field} placeholder="SEARCH ORDER #, NAME OR EMAIL" value={q} onChange={(e) => setQ(e.target.value)} />
        {picked.length > 0 && <button type="button" className="btn-secondary" style={{ height: 48, padding: "0 20px", fontSize: 12 }} onClick={slips}>PRINT {picked.length} PACKING SLIP{picked.length === 1 ? "" : "S"}</button>}
      </div>

      {data && data.items.length === 0 && (
        <Empty title={q ? "NO MATCHES" : status === "to_ship" ? "ALL CAUGHT UP" : "NO ORDERS HERE YET"}>
          {q ? "Try an order number like MR-1001, or part of a name or email." : "Paid orders land here the moment they come in, and you get an email for each one."}
        </Empty>
      )}
      {data?.items.map((o) => (
        <div key={o.id} className="flex items-center gap-[8px] md:gap-[12px] py-[13px]" style={{ borderTop: "1px solid var(--hairline)" }} data-testid={`order-${o.id}`}>
          <label className="flex items-center self-stretch cursor-pointer pr-[6px] -my-[13px]"><input type="checkbox" aria-label={`Select ${o.order_number}`} checked={picked.includes(o.id)} style={{ accentColor: "#111" }}
            onChange={(e) => setPicked(e.target.checked ? [...picked, o.id] : picked.filter((x) => x !== o.id))} /></label>
          <button type="button" className="flex-1 min-w-0 text-left grid grid-cols-[78px_1fr_auto] md:grid-cols-[90px_1fr_150px_90px_90px] items-center gap-[10px]" onClick={() => { spot.current = window.scrollY; setOpen(o.id); }}>
            <span className="t-mono-sm">{o.order_number}</span>
            <span className="min-w-0">
              <span className="t-mono-xs block truncate">{o.customer_name || o.customer_email}</span>
              <span className="t-mono-xs block md:hidden" style={{ color: "var(--muted)" }}>{money(o.amount)} · {o.items} ITEM{o.items === 1 ? "" : "S"}</span>
            </span>
            <span className="t-mono-xs hidden md:block" style={{ color: "var(--muted)" }}>{when(o.paid_at)}</span>
            <span className="hidden md:block">{statusPill(o)}</span>
            <span className="t-mono-sm text-right hidden md:block">{money(o.amount)}</span>
            <span className="md:hidden">{statusPill(o)}</span>
          </button>
        </div>
      ))}
    </div>
  );
}
