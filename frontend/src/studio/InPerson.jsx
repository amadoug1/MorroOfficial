import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/store";
import { thumb } from "@/lib/img";
import { Title, Label, Stat, Notice, Pill, Choice, Empty, Steps, field, money, when, errText } from "./ui";

const newTap = () => `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
const count = (n) => `${n || 0} piece${n === 1 ? "" : "s"}`;

// A Clover sale that came in without a size, usually because the amount was typed by hand.
function NeedsSize({ sale, products, onDone }) {
  const [pid, setPid] = useState(products.length === 1 ? products[0].id : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const prod = products.find((p) => p.id === pid);
  const run = async (path, body) => {
    setBusy(true);
    setErr("");
    try { await api.post(`/admin/in-person/${sale.id}/${path}`, body); onDone(); }
    catch (e) { setErr(errText(e)); setBusy(false); }
  };
  return (
    <div className="p-[16px] mb-[10px]" style={{ border: "1px solid var(--ink)" }} data-testid="needs-size">
      <p className="t-mono-sm">{sale.clover_name} · {money(sale.amount)}</p>
      <p className="t-mono-xs mt-[3px] mb-[12px]" style={{ color: "var(--muted)" }}>CLOVER · {when(sale.sold_at)}</p>
      {products.length > 1 && (
        <select className="t-mono-sm outline-none mb-[10px]" style={field} value={pid} onChange={(e) => setPid(e.target.value)} aria-label="Which product">
          <option value="">WHICH PRODUCT?</option>
          {products.map((p) => <option key={p.id} value={p.id}>{p.name.toUpperCase()}</option>)}
        </select>
      )}
      <div className="flex flex-wrap gap-[8px]">
        {prod?.sizes.map((s) => (
          <button key={s.size} type="button" className="t-mono-sm px-[16px]" style={{ minHeight: 44, border: "1px solid var(--ink)" }} disabled={busy}
            onClick={() => run("assign", { product_id: pid, size: s.size })}>{s.size}</button>
        ))}
        <button type="button" className="t-mono-xs px-[10px]" style={{ minHeight: 44, color: "var(--muted)", textDecoration: "underline" }} disabled={busy}
          onClick={() => run("ignore")}>NOT CLOTHING</button>
      </div>
      {err && <p className="t-mono-xs mt-[8px]" style={{ color: "#B00020" }}>{err}</p>}
    </div>
  );
}

export default function InPerson({ go }) {
  const [d, setD] = useState(null);
  const [pid, setPid] = useState("");
  const [size, setSize] = useState("");
  const [qty, setQty] = useState(1);
  const [price, setPrice] = useState("");
  const [method, setMethod] = useState("cash");
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const tap = useRef(newTap()); // the same tap sent twice counts once

  const load = useCallback(() => api.get("/admin/in-person").then(({ data }) => {
    setD(data);
    setPid((id) => (data.products.some((p) => p.id === id) ? id : data.products[0]?.id || ""));
  }).catch((e) => setMsg({ bad: true, text: errText(e, "Couldn't load this. Refresh the page.") })), []);
  useEffect(() => { load(); }, [load]);

  if (!d) return <div><Title>SELL IN PERSON</Title><p className="t-mono-xs" style={{ color: "var(--muted)" }}>{msg?.text || "LOADING…"}</p></div>;

  const prod = d.products.find((p) => p.id === pid);
  const left = prod?.sizes.find((s) => s.size === size)?.left;
  const most = left == null ? 20 : Math.min(20, left);
  const each = price === "" ? prod?.price || 0 : Math.max(0, parseFloat(price) || 0);
  const methods = [["cash", "CASH"], ...(d.clover ? [] : [["clover", "CLOVER"]]), ["other", "OTHER"]];
  const pick = (id) => { setPid(id); setSize(""); setQty(1); setPrice(""); setMsg(null); };

  const record = async () => {
    if (!size) { setMsg({ bad: true, text: "Tap a size first." }); return; }
    setBusy(true);
    setMsg(null);
    try {
      const { data } = await api.post("/admin/in-person", { product_id: pid, size, qty, method, price: price === "" ? null : each, tap: tap.current });
      tap.current = newTap();
      setMsg({ id: data.id, text: `Sold ${qty} × ${size}.${data.left == null ? "" : ` ${data.left} left, on the website too.`}` });
      setSize(""); setQty(1); setPrice("");
    } catch (e) {
      // No answer = we can't tell if it counted, so the retry keeps the same tap id.
      if (e.response) tap.current = newTap();
      setMsg({ bad: true, text: e.response ? errText(e) : "No connection. Tap again. It won't count twice." });
    } finally { setBusy(false); load(); }
  };

  const undo = async (id) => {
    if (!window.confirm("Undo this sale? The stock goes back up.")) return;
    try { await api.post(`/admin/in-person/${id}/undo`); setMsg({ text: "Undone. Stock is back up." }); }
    catch (e) { setMsg({ bad: true, text: errText(e) }); }
    load();
  };

  return (
    <div className="max-w-[720px]" data-testid="studio-inperson">
      <Title>SELL IN PERSON</Title>

      {d.waiting.length > 0 && (
        <div className="mb-[32px]">
          <Label hint="Clover didn't say, so stock hasn't gone down yet">WHICH SIZE WAS THIS?</Label>
          {d.waiting.map((s) => <NeedsSize key={s.id} sale={s} products={d.products} onDone={load} />)}
        </div>
      )}

      {!prod ? <Empty title="NO PRODUCTS YET">Add a product first, then you can sell it here.</Empty> : (
        <>
          {d.products.length > 1 && (
            <div className="flex gap-[10px] overflow-x-auto mb-[20px] pb-[4px]">
              {d.products.map((p) => (
                <button key={p.id} type="button" onClick={() => pick(p.id)} aria-pressed={p.id === pid} className="shrink-0 text-left" style={{ width: 104, opacity: p.id === pid ? 1 : 0.5 }}>
                  <span className="block" style={{ aspectRatio: "4 / 5", background: "var(--flatlay)", outline: p.id === pid ? "2px solid var(--ink)" : "none", outlineOffset: -2 }}>
                    {p.image && <img src={thumb(p.image)} alt="" className="w-full h-full object-cover" />}
                  </span>
                  <span className="t-mono-xs block mt-[6px]">{p.name.toUpperCase()}</span>
                </button>
              ))}
            </div>
          )}
          <p className="t-mono-sm mb-[12px]">{prod.name.toUpperCase()} · {money(prod.price)}</p>

          <div className="grid gap-[8px] mb-[22px]" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(88px, 1fr))" }}>
            {prod.sizes.map((s) => {
              const on = s.size === size;
              const gone = s.left === 0;
              return (
                <button key={s.size} type="button" aria-pressed={on} disabled={gone} data-testid={`sell-${s.size}`}
                  onClick={() => { setSize(s.size); setQty(1); setMsg(null); }}
                  style={{ height: 76, border: "1px solid var(--ink)", background: on ? "var(--ink)" : "transparent", color: on ? "white" : gone ? "var(--muted-dark)" : "var(--ink)", borderColor: gone ? "var(--hairline)" : "var(--ink)" }}>
                  <span className="font-display block" style={{ fontSize: 20 }}>{s.size}</span>
                  <span className="t-mono-xs">{gone ? "SOLD OUT" : s.left == null ? "NOT COUNTED" : `${s.left} LEFT`}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-x-[28px] gap-y-[18px] mb-[22px]">
            <div><Label>HOW MANY</Label><Steps value={qty} min={1} max={Math.max(1, most)} onChange={setQty} /></div>
            <div style={{ width: 130 }}><Label>PRICE EACH</Label>
              <input type="number" inputMode="decimal" min="0" step="0.01" className="t-mono-sm outline-none" style={field} aria-label="Price each"
                placeholder={(prod.price || 0).toFixed(2)} value={price} onChange={(e) => setPrice(e.target.value)} /></div>
            <div><Label>PAID WITH</Label><Choice label="Paid with" value={method} options={methods} onChange={setMethod} height={48} /></div>
          </div>

          {msg && (
            <p className="t-mono-xs mb-[12px]" role="status" data-testid="sell-msg" style={{ color: msg.bad ? "#B00020" : "var(--ink)" }}>
              {msg.text}{msg.id && <> <button type="button" className="tap" style={{ textDecoration: "underline" }} onClick={() => undo(msg.id)}>UNDO</button></>}
            </p>
          )}
          <button type="button" className="btn-primary w-full" style={{ height: 54 }} disabled={busy} onClick={record} data-testid="sell-go">
            {busy ? "…" : size ? `RECORD SALE · ${money(each * qty)}` : "TAP A SIZE"}
          </button>
          <p className="t-body mt-[10px] mb-[32px]" style={{ fontSize: 13, color: "var(--muted)" }}>
            {d.clover ? "Clover sales come in by themselves. Use this for cash and anything else." : "This only updates your stock. It doesn't charge a card, so take the payment on Clover or in cash first."}
          </p>
        </>
      )}

      <div className="grid grid-cols-2 gap-[10px] mb-[28px]">
        <Stat label="IN PERSON TODAY" value={money(d.today.sales)} sub={count(d.today.items)} />
        <Stat label="LAST 30 DAYS" value={money(d.month.sales)} sub={count(d.month.items)} />
      </div>
      {!d.clover && <Notice>SELLING ON CLOVER? <button type="button" style={{ textDecoration: "underline" }} onClick={() => go("connections")}>CONNECT IT</button> AND THOSE SALES COUNT THEMSELVES.</Notice>}

      {d.sales.length > 0 && <Label>LATEST</Label>}
      {d.sales.map((s) => (
        <div key={s.id} className="flex flex-wrap items-center gap-x-[12px] gap-y-[4px] py-[12px]" style={{ borderTop: "1px solid var(--hairline)", color: s.status === "counted" ? "var(--ink)" : "var(--muted)" }}>
          <span className="flex-1 min-w-[180px]">
            <span className="t-mono-sm block">{s.name} · {s.size}{s.qty > 1 ? ` × ${s.qty}` : ""}</span>
            <span className="t-mono-xs block" style={{ color: "var(--muted)" }}>{when(s.sold_at)} · {s.method.toUpperCase()}</span>
          </span>
          {s.status !== "counted" && <Pill>{s.status.toUpperCase()}</Pill>}
          <span className="t-mono-sm">{money(s.amount)}</span>
          {s.source === "studio" && s.status === "counted" && <button type="button" className="tap t-mono-xs" style={{ textDecoration: "underline" }} onClick={() => undo(s.id)}>UNDO</button>}
        </div>
      ))}
    </div>
  );
}
