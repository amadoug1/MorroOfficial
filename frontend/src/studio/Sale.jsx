import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/store";
import { thumb } from "@/lib/img";
import { Title, Label, Toggle, Stat, Empty, field, money, errText } from "./ui";

const NY = { timeZone: "America/New_York" };
const niceTime = (iso) => `${new Date(iso).toLocaleString("en-US", { ...NY, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).toUpperCase()} ET`;
const nyDate = (addDays = 0) => new Date(Date.now() + addDays * 86400000).toLocaleDateString("en-CA", NY);

const fresh = () => ({ name: "3 DAY SALE", starts_local: `${nyDate()}T00:00`, ends_local: `${nyDate(2)}T23:59`, prices: {}, hero: true, countdown: true });

function toForm(sale) {
  // A finished sale is a starting point for the next one: same name and prices, new dates.
  if (!sale) return fresh();
  const over = sale.status === "ended";
  const prices = Object.fromEntries(Object.entries(sale.prices || {}).map(([k, v]) => [k, String(v)]));
  const dates = over ? fresh() : sale;
  return { name: sale.name, starts_local: dates.starts_local, ends_local: dates.ends_local, prices, hero: !!sale.hero, countdown: !!sale.countdown };
}

function statusText(sale) {
  if (sale?.status === "live") return `LIVE NOW — ENDS ${niceTime(sale.ends_at)}. PRICES GO BACK BY THEMSELVES.`;
  if (sale?.status === "scheduled") return `SCHEDULED — STARTS ${niceTime(sale.starts_at)}, ENDS ${niceTime(sale.ends_at)}. NOTHING ELSE TO DO.`;
  return "NO SALE RUNNING. SET ONE UP BELOW; IT STARTS AND ENDS BY ITSELF.";
}

const percentOff = (price, regular) => {
  const [p, r] = [Math.round(price * 100), Math.round(regular * 100)];
  return Math.floor(((r - p) * 100) / r);
};

function Preview({ form, products }) {
  const on = products.map((p) => ({ p, v: parseFloat(form.prices[p.id]) })).filter(({ p, v }) => v > 0 && v < p.price);
  const pairs = new Set(on.map(({ p, v }) => `${v}/${p.price}`));
  const top = on.reduce((m, { p, v }) => Math.max(m, percentOff(v, p.price)), 0);
  const show = (v) => (v % 1 ? money(v) : `$${v}`);
  return (
    <div>
      <Label>WHAT CUSTOMERS SEE</Label>
      <div style={{ background: "#000", color: "#fff", padding: "24px 20px" }} data-testid="sale-preview">
        <p className="font-display" style={{ fontSize: 28, lineHeight: 1, overflowWrap: "anywhere" }}>{form.name || "SALE NAME"}</p>
        {on.length === 0 ? <p className="t-mono-xs mt-[16px]" style={{ color: "var(--muted-dark)" }}>ADD A SALE PRICE TO SEE IT HERE</p>
          : pairs.size === 1 ? (
            <div className="flex items-end mt-[16px]" style={{ gap: 12 }}>
              <span className="font-display" style={{ fontSize: 46, lineHeight: 0.8 }}>{show(on[0].v)}</span>
              <s className="t-mono-sm" style={{ color: "var(--muted-dark)" }}>{show(on[0].p.price)}</s>
            </div>
          ) : <p className="font-display mt-[16px]" style={{ fontSize: 26 }}>UP TO {top}% OFF</p>}
        {form.countdown && <p className="t-mono-xs mt-[18px]">+ LIVE COUNTDOWN</p>}
      </div>
      <p className="t-mono-xs mt-[10px]" style={{ color: "var(--muted)", lineHeight: 1.7 }}>THE TOP BAR, SHOP, PRODUCT PAGE, BAG AND CHECKOUT ALL SHOW THE SALE PRICE WITH THE REGULAR PRICE CROSSED OUT.</p>
    </div>
  );
}

export default function Sale({ settings, onSettings }) {
  const [data, setData] = useState(null);
  const [products, setProducts] = useState([]);
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k, v) => { setMsg(""); setErr(""); setForm((f) => ({ ...f, [k]: v })); };

  const show = useCallback((d) => { setData(d); setForm(toForm(d.sale)); }, []);
  useEffect(() => {
    Promise.all([api.get("/admin/sale"), api.get("/products", { params: { include_all: true } })])
      .then(([s, p]) => { setProducts(p.data); show(s.data); })
      .catch((e) => setErr(errText(e, "Couldn't load the sale. Check you're still signed in.")));
  }, [show]);

  const run = async (call, done) => {
    setErr(""); setMsg(""); setBusy(true);
    try {
      const { data: d } = await call();
      show(d);
      setMsg(done(d.sale));
      api.get("/admin/settings").then(({ data: s }) => onSettings(s)).catch(() => {});
    } catch (e) { setErr(errText(e, "That didn't save. Check you're still signed in.")); } finally { setBusy(false); }
  };

  const save = (e) => {
    e.preventDefault();
    const prices = Object.fromEntries(Object.entries(form.prices).filter(([, v]) => v !== "").map(([k, v]) => [k, parseFloat(v)]));
    run(() => api.put("/admin/sale", { ...form, prices }),
      (s) => (s.status === "live" ? "SAVED — THE SALE IS ON." : "SAVED — THE SALE WILL START BY ITSELF."));
  };
  const end = () => {
    const live = data.sale.status === "live";
    if (!window.confirm(live ? "End the sale now? Every price goes back to normal right away." : "Cancel this sale before it starts?")) return;
    run(() => api.post("/admin/sale/end"), () => (live ? "SALE ENDED — PRICES ARE BACK TO NORMAL." : "SALE CANCELLED."));
  };

  if (!form) return <p className="t-mono-xs" style={{ color: "var(--muted)" }}>{err || "LOADING…"}</p>;
  const { sale, summary } = data;
  const active = sale?.status === "live" || sale?.status === "scheduled";
  const onSale = products.filter((p) => sale?.prices?.[p.id]);
  const unseen = !active ? "" : settings?.drop_live ? "DROP MODE IS ON, SO SHOPPERS CAN'T SEE THE SALE UNTIL THE STORE OPENS."
    : onSale.length > 0 && onSale.every((p) => p.hidden) ? "EVERY PRODUCT IN THIS SALE IS HIDDEN, SO SHOPPERS CAN'T SEE IT." : "";

  return (
    <div data-testid="studio-sale">
      <Title>SALE</Title>
      <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,640px)_minmax(240px,320px)] gap-[40px]">
        <form onSubmit={save} className="flex flex-col gap-[20px] min-w-0">
          <p data-testid="sale-status" className="t-mono-xs py-[12px] px-[14px]"
            style={{ background: sale?.status === "live" ? "var(--ink)" : "var(--studio)", color: sale?.status === "live" ? "white" : "var(--ink)", lineHeight: 1.7 }}>{statusText(sale)}</p>
          {unseen && <p className="t-mono-xs" role="alert" style={{ color: "#B00020", lineHeight: 1.7 }} data-testid="sale-unseen">{unseen}</p>}
          {sale && sale.status !== "scheduled" && (
            <div>
              {!active && <Label>LAST SALE: {sale.name.toUpperCase()}</Label>}
              <div className="grid grid-cols-2 md:grid-cols-3 gap-[10px] [&>*:last-child]:col-span-2 md:[&>*:last-child]:col-span-1" data-testid="sale-summary">
                <Stat label="ORDERS" value={summary.orders} /><Stat label="ITEMS SOLD" value={summary.items} /><Stat label="SALES" value={money(summary.sales)} />
              </div>
            </div>
          )}
          <div><Label hint="shown big on the homepage">SALE NAME</Label>
            <input data-testid="sale-name" required maxLength={40} className="t-mono-sm outline-none" style={field} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="3 DAY SALE" /></div>
          <div className="grid grid-cols-[minmax(0,1fr)] md:grid-cols-2 gap-[14px]">
            <div><Label hint="New York time">STARTS</Label>
              <input data-testid="sale-starts" required type="datetime-local" className="t-mono-sm outline-none" style={field} value={form.starts_local} onChange={(e) => set("starts_local", e.target.value)} /></div>
            <div><Label hint="New York time">ENDS</Label>
              <input data-testid="sale-ends" required type="datetime-local" className="t-mono-sm outline-none" style={field} value={form.ends_local} onChange={(e) => set("ends_local", e.target.value)} /></div>
          </div>
          <div>
            <Label hint="leave blank to keep a product at full price">SALE PRICES</Label>
            {products.length === 0 && <Empty title="NO PRODUCTS YET">Add a product first.</Empty>}
            {products.map((p) => {
              const v = parseFloat(form.prices[p.id]);
              const ok = v > 0 && v < p.price;
              return (
                <div key={p.id} className="flex flex-wrap items-center gap-[12px] py-[12px]" style={{ borderTop: "1px solid var(--hairline)" }}>
                  <div className="shrink-0" style={{ width: 48, height: 60, background: "var(--flatlay)" }}>{p.images?.[0] && <img src={thumb(p.images[0])} alt="" className="w-full h-full object-cover" />}</div>
                  <div className="flex-1 min-w-[130px]">
                    <p className="t-mono-sm">{p.name}</p>
                    <p className="t-mono-xs mt-[3px]" style={{ color: "var(--muted)" }}>REGULAR {money(p.price)}{p.hidden ? " · HIDDEN" : ""}{p.sold_out ? " · SOLD OUT" : ""}</p>
                  </div>
                  <div className="flex items-center gap-[10px]">
                    <span className="t-mono-sm">$</span>
                    <input data-testid={`sale-price-${p.slug}`} aria-label={`Sale price for ${p.name}`} type="number" inputMode="decimal" step="0.01" min="0.5"
                      className="t-mono-sm outline-none" style={{ ...field, width: 104 }} placeholder={p.price.toFixed(2)} value={form.prices[p.id] ?? ""}
                      onChange={(e) => set("prices", { ...form.prices, [p.id]: e.target.value })} />
                    <span className="t-mono-xs" style={{ width: 66, color: v && !ok ? "#B00020" : "var(--muted)" }}>
                      {ok ? `${percentOff(v, p.price)}% OFF` : v ? "TOO HIGH" : ""}</span>
                  </div>
                </div>
              );
            })}
          </div>
          <div>
            <Toggle on={form.hero} onChange={(v) => set("hero", v)} label="BIG SALE LOOK ON THE HOMEPAGE" hint="Off keeps your normal homepage and only shows the prices." testid="sale-hero-toggle" />
            <Toggle on={form.countdown} onChange={(v) => set("countdown", v)} label="SHOW COUNTDOWN" hint="A live clock counting down to the end of the sale." testid="sale-countdown-toggle" />
          </div>
          {err && <p className="t-mono-xs" role="alert" style={{ color: "#B00020" }} data-testid="sale-error">{err}</p>}
          {msg && <p className="t-mono-xs" role="status" data-testid="sale-msg">{msg}</p>}
          <div className="flex flex-wrap items-center gap-[18px]">
            <button type="submit" data-testid="sale-save" className="btn-primary" style={{ height: 50, padding: "0 34px" }} disabled={busy}>{busy ? "SAVING…" : active ? "SAVE CHANGES" : "SAVE SALE"}</button>
            {active && <button type="button" data-testid="sale-end" className="tap t-mono-xs" style={{ textDecoration: "underline" }} disabled={busy} onClick={end}>{sale.status === "live" ? "END SALE NOW" : "CANCEL SALE"}</button>}
            <a href="/" target="_blank" rel="noreferrer" className="tap t-mono-xs ml-auto" style={{ textDecoration: "underline" }}>VIEW SITE ↗</a>
          </div>
        </form>
        <Preview form={form} products={products} />
      </div>
    </div>
  );
}
