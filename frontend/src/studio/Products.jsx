import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/store";
import { thumb } from "@/lib/img";
import { Title, Label, Pill, Notice, Empty, Toggle, PhotoList, field, area, money, errText } from "./ui";

const CATEGORIES = ["tees", "sweatshirts", "sweaters", "pants", "sweatpants", "shorts", "outerwear", "headwear", "accessories"];
const COLLECTIONS = [["drop-1", "DROP 01"], ["drop-2", "DROP 02"], ["new-arrivals", "NEW ARRIVALS"]];
const SIZE_SETS = [["S", "M", "L", "XL"], ["XS", "S", "M", "L", "XL", "XXL"], ["ONE SIZE"]];

const blank = () => ({
  name: "", category: "sweatshirts", price: "", description: "", details: "", images: [],
  colors: [{ name: "", hex: "#111111" }], sizes: ["S", "M", "L", "XL"], stock: {}, track: false,
  collections: [], sold_out: false, hidden: true,
});

function toForm(p) {
  const colors = (p.colors || []).map((name, i) => ({ name, hex: (p.color_hexes || [])[i] || "#111111" }));
  return {
    name: p.name, category: p.category, price: String(p.price), description: p.description || "",
    details: (p.details || []).join("\n"), images: p.images || [],
    colors: colors.length ? colors : [{ name: "", hex: "#111111" }], sizes: p.sizes || [],
    stock: p.stock || {}, track: !!(p.stock && Object.keys(p.stock).length),
    collections: p.collections || [], sold_out: !!p.sold_out, hidden: !!p.hidden,
  };
}

function stockText(p) {
  const s = p.stock || {};
  if (!Object.keys(s).length) return "";
  const total = Object.values(s).reduce((a, b) => a + (Number(b) || 0), 0);
  const out = (p.sizes || []).filter((z) => s[z] === 0);
  return `${total} IN STOCK${out.length ? ` · ${out.join(", ")} SOLD OUT` : ""}`;
}

function Editor({ product, onDone }) {
  const [f, setF] = useState(product ? toForm(product) : blank());
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [newSize, setNewSize] = useState("");
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => { window.scrollTo(0, 0); }, []);

  const save = async (e) => {
    e.preventDefault();
    setErr("");
    if (!f.images.length) { setErr("Add at least one photo."); return; }
    setBusy(true);
    const colors = f.colors.filter((c) => c.name.trim());
    const payload = {
      name: f.name.trim(), category: f.category, price: parseFloat(f.price) || 0, description: f.description.trim(),
      details: f.details.split("\n").map((s) => s.trim()).filter(Boolean), images: f.images,
      colors: colors.map((c) => c.name.trim()), color_hexes: colors.map((c) => c.hex),
      sizes: f.sizes, collections: f.collections, sold_out: f.sold_out, hidden: f.hidden,
      stock: f.track ? Object.fromEntries(f.sizes.map((s) => [s, Number(f.stock[s]) || 0])) : {},
      ...(product ? { stock_seen: product.stock || {} } : {}), // sales made while this was open stay counted
    };
    try {
      if (product) await api.put(`/products/${product.id}`, payload);
      else await api.post("/products", payload);
      onDone(product ? "Saved." : f.hidden ? "Product added as hidden. Switch on SHOW ON SITE when it's ready." : "Product added and live on the site.");
    } catch (e2) {
      setErr(errText(e2, "Couldn't save. Check you're still signed in."));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete ${product.name}? It disappears from the site. Past orders keep their record. This can't be undone.`)) return;
    await api.delete(`/products/${product.id}`);
    onDone("Product deleted.");
  };

  const toggleSize = (s) => set("sizes", f.sizes.includes(s) ? f.sizes.filter((x) => x !== s) : [...f.sizes, s]);
  const restocking = f.sold_out && f.track && f.sizes.some((s) => Number(f.stock[s]) > 0);

  return (
    <form onSubmit={save} className="max-w-[720px]" data-testid="product-form">
      <button type="button" className="tap t-mono-xs mb-[18px]" onClick={() => onDone("")}>← ALL PRODUCTS</button>
      <Title>{product ? "EDIT PRODUCT" : "NEW PRODUCT"}</Title>

      <div className="flex flex-col gap-[22px]">
        <div>
          <Label hint="first photo is the main one; you can add several at once">PHOTOS</Label>
          <PhotoList value={f.images} onChange={(v) => set("images", v)} />
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)] md:grid-cols-[1fr_160px] gap-[14px]">
          <div><Label>NAME</Label>
            <input data-testid="form-name" required className="t-mono-sm outline-none" style={field} value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="MORRO ARCHIVE HOODIE" /></div>
          <div><Label>PRICE (USD)</Label>
            <input data-testid="form-price" required type="number" step="0.01" min="0" className="t-mono-sm outline-none" style={field} value={f.price} onChange={(e) => set("price", e.target.value)} placeholder="75.00" /></div>
        </div>

        <div><Label>DESCRIPTION</Label>
          <textarea data-testid="form-description" className="t-body outline-none" style={{ ...area, fontSize: 14 }} value={f.description} onChange={(e) => set("description", e.target.value)} /></div>

        <div><Label hint="one per line">DETAILS</Label>
          <textarea data-testid="form-details" className="t-body outline-none" style={{ ...area, fontSize: 14 }} value={f.details} onChange={(e) => set("details", e.target.value)}
            placeholder={"Heavyweight 450gsm fleece\nOversized fit\nMade in Portugal"} /></div>

        <div className="grid grid-cols-[minmax(0,1fr)] md:grid-cols-2 gap-[14px]">
          <div><Label>CATEGORY</Label>
            <select data-testid="form-category" className="t-mono-sm outline-none" style={field} value={f.category} onChange={(e) => set("category", e.target.value)}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c.toUpperCase()}</option>)}
            </select></div>
          <div><Label>COLLECTIONS</Label>
            <div className="flex flex-wrap gap-[16px] items-center" style={{ minHeight: 48 }}>
              {COLLECTIONS.map(([k, l]) => (
                <label key={k} className="t-mono-xs flex items-center gap-[7px] py-[10px] md:py-0 cursor-pointer">
                  <input type="checkbox" checked={f.collections.includes(k)} style={{ accentColor: "#111" }}
                    onChange={() => set("collections", f.collections.includes(k) ? f.collections.filter((x) => x !== k) : [...f.collections, k])} />{l}
                </label>
              ))}
            </div></div>
        </div>

        <div>
          <Label>COLOR</Label>
          {f.colors.map((c, i) => (
            <div key={i} className="flex gap-[10px] mb-[8px] items-center">
              <input type="color" value={c.hex} aria-label="Color swatch" style={{ width: 48, height: 48, border: "1px solid var(--ink)", padding: 2, background: "white" }}
                onChange={(e) => set("colors", f.colors.map((x, k) => (k === i ? { ...x, hex: e.target.value } : x)))} />
              <input className="t-mono-sm outline-none flex-1" style={field} placeholder="FADED BLACK" value={c.name}
                onChange={(e) => set("colors", f.colors.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} />
              {f.colors.length > 1 && <button type="button" className="t-mono-xs" style={{ color: "var(--muted)" }} onClick={() => set("colors", f.colors.filter((_, k) => k !== i))}>REMOVE</button>}
            </div>
          ))}
          <button type="button" className="tap t-mono-xs mt-[6px]" style={{ textDecoration: "underline" }} onClick={() => set("colors", [...f.colors, { name: "", hex: "#111111" }])}>+ ANOTHER COLOR</button>
        </div>

        <div>
          <Label>SIZES</Label>
          <div className="flex flex-wrap gap-[8px] mb-[10px]">
            {[...new Set([...SIZE_SETS.flat(), ...f.sizes])].map((s) => (
              <button type="button" key={s} onClick={() => toggleSize(s)} className="t-mono-xs px-[12px]"
                style={{ height: 42, minWidth: 44, border: "1px solid var(--ink)", background: f.sizes.includes(s) ? "var(--ink)" : "transparent", color: f.sizes.includes(s) ? "white" : "var(--ink)" }}>{s}</button>
            ))}
            <input className="t-mono-xs outline-none" style={{ ...field, height: 42, width: 110 }} placeholder="+ OTHER" value={newSize}
              onChange={(e) => setNewSize(e.target.value.toUpperCase())}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (newSize.trim() && !f.sizes.includes(newSize.trim())) set("sizes", [...f.sizes, newSize.trim()]); setNewSize(""); } }} />
          </div>
          <Toggle on={f.track} onChange={(v) => set("track", v)} label="TRACK STOCK"
            hint="Sizes sell out on their own when they hit zero, and the site shows ONLY 3 LEFT when it's low." />
          {f.track && (
            <div className="grid gap-[10px] mt-[6px]" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(90px, 1fr))" }}>
              {f.sizes.map((s) => (
                <div key={s}><p className="t-mono-xs mb-[4px]">{s}</p>
                  <input type="number" min="0" className="t-mono-sm outline-none" style={field} value={f.stock[s] ?? ""} placeholder="0"
                    onChange={(e) => set("stock", { ...f.stock, [s]: e.target.value === "" ? "" : Math.max(0, parseInt(e.target.value, 10) || 0) })} /></div>
              ))}
            </div>
          )}
        </div>

        <div>
          <Toggle on={!f.hidden} onChange={(v) => set("hidden", !v)} label="SHOW ON SITE" hint="Off keeps it as a draft only you can see in Studio." testid="form-visible" />
          <Toggle on={f.sold_out} onChange={(v) => set("sold_out", v)} label="SOLD OUT" hint="Shows SOLD OUT and lets people sign up for a restock alert." testid="form-sold-out" />
          {restocking && <Notice>YOU ADDED STOCK BUT IT'S STILL MARKED SOLD OUT. SWITCH SOLD OUT OFF TO SELL IT AGAIN.</Notice>}
        </div>

        {err && <p className="t-mono-xs" style={{ color: "#B00020" }} data-testid="form-error">{err}</p>}
        <div className="flex flex-wrap items-center gap-[16px]">
          <button data-testid="form-save" type="submit" className="btn-primary" style={{ height: 50, padding: "0 34px" }} disabled={busy}>
            {busy ? "SAVING…" : product ? "SAVE CHANGES" : "ADD PRODUCT"}
          </button>
          {product && <a href={`/product/${product.slug}`} target="_blank" rel="noreferrer" className="tap t-mono-xs" style={{ textDecoration: "underline" }}>VIEW ON SITE ↗</a>}
          {product && <button type="button" className="tap t-mono-xs ml-auto" style={{ color: "var(--muted)" }} onClick={remove}>DELETE PRODUCT</button>}
        </div>
      </div>
    </form>
  );
}

export default function Products({ go }) {
  const [list, setList] = useState(null);
  const [editing, setEditing] = useState(null); // product, "new", or null
  const [msg, setMsg] = useState("");
  const [restock, setRestock] = useState({});

  const load = useCallback(async () => {
    const [{ data }, aud] = await Promise.all([
      api.get("/products", { params: { include_all: true } }),
      api.get("/admin/campaigns/audience").catch(() => ({ data: {} })),
    ]);
    setList(data);
    setRestock(aud.data.restock || {});
  }, []);
  useEffect(() => { load().catch((e) => setMsg(errText(e, "Couldn't load your products. Refresh and try again."))); }, [load]);

  const move = async (i, d) => {
    const next = [...list];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setList(next);
    await api.put("/admin/products/order", { ids: next.map((p) => p.id) }).catch(() => setMsg("Couldn't save the new order."));
  };

  if (editing) {
    return <Editor product={editing === "new" ? null : editing} onDone={(m) => { setEditing(null); setMsg(m); load(); window.scrollTo(0, 0); }} />;
  }

  return (
    <div data-testid="studio-products">
      <Title action={<button type="button" data-testid="admin-new-product" className="btn-primary shrink-0 whitespace-nowrap" style={{ height: 42, padding: "0 20px", fontSize: 12 }} onClick={() => { setMsg(""); setEditing("new"); }}>+ ADD PRODUCT</button>}>
        PRODUCTS
      </Title>
      {msg && <Notice>{msg}</Notice>}
      {list && list.length === 0 && <Empty title="NO PRODUCTS YET">Add your first piece with photos, sizes and stock.</Empty>}
      {list && list.length > 1 && <p className="t-mono-xs mb-[10px]" style={{ color: "var(--muted)" }}>USE ↑ ↓ TO SET THE ORDER THEY APPEAR IN THE SHOP.</p>}
      {list?.map((p, i) => {
        const waiting = restock[p.slug] || 0;
        return (
          <div key={p.id} className="flex items-center gap-[14px] py-[12px]" style={{ borderTop: "1px solid var(--hairline)" }} data-testid={`admin-product-${p.slug}`}>
            <div className="flex flex-col shrink-0">
              <button type="button" className="t-mono-xs px-[10px] py-[12px] md:p-0 -ml-[10px] md:ml-0" aria-label="Move up" style={{ opacity: i ? 1 : 0.2 }} onClick={() => move(i, -1)}>↑</button>
              <button type="button" className="t-mono-xs px-[10px] py-[12px] md:p-0 -ml-[10px] md:ml-0" aria-label="Move down" style={{ opacity: i < list.length - 1 ? 1 : 0.2 }} onClick={() => move(i, 1)}>↓</button>
            </div>
            <button type="button" className="shrink-0" style={{ width: 48, height: 60, background: "var(--flatlay)" }} onClick={() => setEditing(p)}>
              {p.images?.[0] && <img src={thumb(p.images[0])} alt="" className="w-full h-full object-cover" loading="lazy" />}
            </button>
            <button type="button" className="flex-1 min-w-0 text-left" onClick={() => setEditing(p)}>
              <p className="t-mono-sm truncate">{p.name}</p>
              <p className="t-mono-xs mt-[3px]" style={{ color: "var(--muted)" }}>{money(p.price)} · {(p.sizes || []).join(" ")}{stockText(p) ? ` · ${stockText(p)}` : ""}</p>
              <span className="flex flex-wrap gap-[6px] mt-[6px]">
                {p.hidden && <Pill>HIDDEN</Pill>}
                {p.sold_out && <Pill dark>SOLD OUT</Pill>}
                {waiting > 0 && <Pill>{waiting} WAITING FOR RESTOCK</Pill>}
              </span>
            </button>
            {waiting > 0 && (
              <button type="button" className="t-mono-xs shrink-0 hidden md:block" style={{ textDecoration: "underline" }}
                onClick={() => go("send", { segment: `restock:${p.slug}`, product: p })}>EMAIL RESTOCK LIST</button>
            )}
            <button type="button" data-testid={`admin-edit-${p.slug}`} className="tap t-mono-xs shrink-0" onClick={() => setEditing(p)}>EDIT</button>
          </div>
        );
      })}
    </div>
  );
}
