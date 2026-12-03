import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, useStore, ADMIN_TOKEN_KEY } from "../lib/store";
import { thumb } from "@/lib/img";
import { usePageTitle } from "@/lib/usePageTitle";

const EMPTY = {
  name: "", category: "sweatshirts", price: "", description: "", details: "",
  images: "", colors: "", color_hexes: "", sizes: "S,M,L,XL",
  collections: [], sold_out: false,
};
const CATEGORIES = ["tees", "sweatshirts", "sweaters", "pants", "sweatpants", "shorts", "outerwear", "headwear", "accessories"];
const COLLECTIONS = [["drop-1", "DROP 01"], ["drop-2", "DROP 02"], ["new-arrivals", "NEW ARRIVALS"]];

const field = { border: "1px solid var(--ink)", height: 52, padding: "0 15px" };

function SectionTitle({ children }) {
  return <p className="font-display mb-[25px]" style={{ fontSize: 20 }}>{children}</p>;
}

function Toggle({ on, onChange, label, testid }) {
  return (
    <div className="flex items-center justify-between py-[15px]" style={{ borderTop: "1px solid var(--hairline)" }}>
      <span className="t-mono-sm">{label}</span>
      <button
        data-testid={testid}
        onClick={() => onChange(!on)}
        style={{ width: 44, height: 24, border: "1px solid var(--ink)", position: "relative", background: on ? "var(--ink)" : "transparent" }}
      >
        <span style={{ position: "absolute", top: 2, left: on ? 22 : 2, width: 18, height: 18, background: on ? "white" : "var(--ink)", transition: "left 200ms ease" }} />
      </button>
    </div>
  );
}

function DropStatus({ settings }) {
  const expired = settings.drop_mode && !settings.drop_live;
  const text = settings.drop_live
    ? "LIVE — EVERYONE SEES THE COUNTDOWN. CHECKOUT AND PRODUCTS ARE LOCKED. ONLY PEOPLE WITH THE EARLY-ACCESS PASSWORD CAN SHOP."
    : expired
      ? "ON, BUT THE DROP TIME HAS PASSED — THE SITE IS PUBLIC. CLEAR OR MOVE THE DROP DATE TO GO LIVE AGAIN."
      : "OFF — THE STORE IS OPEN TO EVERYONE.";
  return (
    <p data-testid="dm-status" className="t-mono-xs py-[12px] px-[15px] mb-[10px]"
      style={{ background: settings.drop_live ? "var(--ink)" : "var(--studio)", color: settings.drop_live ? "white" : "var(--ink)" }}>
      STATUS: {text}
    </p>
  );
}

function DropModePanel({ settings, onSaved }) {
  const { refreshSettings } = useStore();
  const [form, setForm] = useState(settings);
  const [msg, setMsg] = useState("");

  useEffect(() => setForm(settings), [settings]);

  // The switch takes effect immediately; the fields below still use SAVE SETTINGS.
  const [switching, setSwitching] = useState(false);
  const flip = async (on) => {
    setMsg("");
    setSwitching(true);
    const update = { drop_mode: on };
    // Turning it on with a drop time that already passed would switch straight back off.
    let cleared = false;
    if (on && form.drop_at && new Date(form.drop_at) <= new Date()) {
      update.drop_at = "";
      cleared = true;
    }
    try {
      const { data } = await api.put("/settings", update);
      onSaved(data);
      setForm((f) => ({ ...f, ...update }));
      await refreshSettings();
      setMsg(on
        ? `DROP MODE IS ON — THE STORE IS CLOSED FOR EVERYONE.${cleared ? " THE OLD DROP TIME HAD PASSED, SO IT WAS CLEARED (NO COUNTDOWN)." : ""}`
        : "DROP MODE IS OFF — THE STORE IS OPEN.");
    } catch {
      setMsg("COULDN'T SWITCH DROP MODE — CHECK YOU'RE STILL SIGNED IN AND TRY AGAIN.");
    } finally {
      setSwitching(false);
    }
  };

  const [saveMsg, setSaveMsg] = useState("");
  const save = async () => {
    setSaveMsg("");
    // eslint-disable-next-line no-unused-vars
    const { drop_mode, drop_live, ...fields } = form; // the switch saves itself
    try {
      const { data } = await api.put("/settings", fields);
      onSaved(data);
      await refreshSettings();
      setSaveMsg("SAVED");
    } catch {
      setSaveMsg("SAVE FAILED — CHECK YOU'RE STILL SIGNED IN.");
    }
  };

  const setTeaser = (i, key, val) => {
    const teasers = [...(form.teasers || [])];
    while (teasers.length < 4) teasers.push({ number: `00${teasers.length + 1}`, label: "CLASSIFIED", image: "" });
    teasers[i] = { ...teasers[i], [key]: val };
    setForm({ ...form, teasers });
  };

  const setWild = (i, val) => {
    const wild = [...(form.wild_images || ["", "", ""])];
    wild[i] = val;
    setForm({ ...form, wild_images: wild });
  };

  return (
    <div className="max-w-[640px]" data-testid="drop-mode-panel">
      <SectionTitle>DROP MODE</SectionTitle>
      <DropStatus settings={settings} />
      <Toggle on={!!settings.drop_mode} onChange={(v) => !switching && flip(v)} label={`DROP MODE: ${settings.drop_mode ? "ON" : "OFF"}`} testid="drop-mode-toggle" />
      {msg && <p className="t-mono-xs mt-[10px]" data-testid="dm-switch-msg">{msg}</p>}
      <div className="flex flex-col gap-[15px] mt-[25px]">
        <input data-testid="dm-announcement" placeholder="ANNOUNCEMENT BAR TEXT" className="t-mono-sm bg-transparent outline-none" style={field}
          value={form.announcement_text || ""} onChange={(e) => setForm({ ...form, announcement_text: e.target.value })} />
        <div className="grid grid-cols-2 gap-[15px]">
          <input data-testid="dm-drop-label" placeholder="DROP LABEL (DROP 01)" className="t-mono-sm bg-transparent outline-none" style={field}
            value={form.drop_label || ""} onChange={(e) => setForm({ ...form, drop_label: e.target.value })} />
          <input data-testid="dm-drop-at" type="datetime-local" className="t-mono-sm bg-transparent outline-none" style={field}
            value={form.drop_at ? form.drop_at.slice(0, 16) : ""} onChange={(e) => setForm({ ...form, drop_at: e.target.value ? new Date(e.target.value).toISOString() : "" })} />
        </div>
        <input data-testid="dm-display-date" placeholder="DISPLAY DATE (FRI 05 DEC / 7:00 PM EST)" className="t-mono-sm bg-transparent outline-none" style={field}
          value={form.drop_display_date || ""} onChange={(e) => setForm({ ...form, drop_display_date: e.target.value })} />
        <input data-testid="dm-password" placeholder="EARLY-ACCESS PASSWORD" className="t-mono-sm bg-transparent outline-none" style={field}
          value={form.drop_password || ""} onChange={(e) => setForm({ ...form, drop_password: e.target.value })} />
        <input data-testid="dm-shipping-fee" type="number" step="0.01" min="0" placeholder="FLAT SHIPPING FEE (USD) — LEAVE EMPTY TO CHARGE AT CHECKOUT" className="t-mono-sm bg-transparent outline-none" style={field}
          value={form.shipping_fee ?? ""} onChange={(e) => setForm({ ...form, shipping_fee: e.target.value === "" ? null : parseFloat(e.target.value) })} />

        <p className="t-mono-xs mt-[15px]" style={{ color: "var(--muted)" }}>TEASER TILES (1–4)</p>
        {[0, 1, 2, 3].map((i) => {
          const t = (form.teasers || [])[i] || { number: `00${i + 1}`, label: "", image: "" };
          return (
            <div key={i} className="grid grid-cols-[80px_1fr_1fr] gap-[10px] items-center">
              <input data-testid={`dm-teaser-number-${i}`} placeholder="001" className="t-mono-sm bg-transparent outline-none" style={field}
                value={t.number} onChange={(e) => setTeaser(i, "number", e.target.value)} />
              <input data-testid={`dm-teaser-label-${i}`} placeholder="LABEL (SOON / CLASSIFIED)" className="t-mono-sm bg-transparent outline-none" style={field}
                value={t.label} onChange={(e) => setTeaser(i, "label", e.target.value)} />
              <input data-testid={`dm-teaser-image-${i}`} placeholder="IMAGE URL (SHOWN BLURRED)" className="t-mono-sm bg-transparent outline-none" style={field}
                value={t.image} onChange={(e) => setTeaser(i, "image", e.target.value)} />
            </div>
          );
        })}

        <p className="t-mono-xs mt-[15px]" style={{ color: "var(--muted)" }}>IN THE WILD IMAGES (HOMEPAGE, 1–3)</p>
        {[0, 1, 2].map((i) => (
          <input key={i} data-testid={`dm-wild-${i}`} placeholder={`LIFESTYLE PHOTO ${String(i + 1).padStart(2, "0")} URL`} className="t-mono-sm bg-transparent outline-none" style={field}
            value={(form.wild_images || [])[i] || ""} onChange={(e) => setWild(i, e.target.value)} />
        ))}


        {saveMsg && <p className="t-mono-xs" data-testid="dm-save-msg">{saveMsg}</p>}
        <button data-testid="dm-save" className="btn-primary" onClick={save}>SAVE SETTINGS</button>
      </div>
    </div>
  );
}


const SOURCE_LABELS = {
  popup: "Popup", "drop-page": "Drop page", home: "Home page", teaser: "Drop teaser", restock: "Restock alert",
  checkout: "Checkout", footer: "Footer", import: "Imported", other: "Other",
};

function Stat({ label, value }) {
  return (
    <div className="p-[15px]" style={{ background: "var(--studio)" }}>
      <p className="t-mono-xs" style={{ color: "var(--muted)" }}>{label}</p>
      <p className="font-display mt-[6px]" style={{ fontSize: 28 }}>{value}</p>
    </div>
  );
}

function PopupSettings({ settings, onSaved }) {
  const [form, setForm] = useState(settings.popup || {});
  const [msg, setMsg] = useState("");
  useEffect(() => setForm(settings.popup || {}), [settings]);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const save = async () => {
    setMsg("");
    try {
      const { data } = await api.put("/settings", { popup: { ...form, delay_seconds: Number(form.delay_seconds) || 12 } });
      onSaved(data);
      setMsg("SAVED");
    } catch {
      setMsg("SAVE FAILED");
    }
  };
  return (
    <div className="max-w-[560px]" data-testid="popup-settings">
      <Toggle on={!!form.enabled} onChange={(v) => set("enabled", v)} label="SHOW THE SIGNUP POPUP" testid="popup-enabled" />
      <div className="flex flex-col gap-[12px] pt-[10px]">
        <label className="t-mono-xs" style={{ color: "var(--muted)" }}>HEADLINE</label>
        <input className="t-mono-sm outline-none" style={field} value={form.headline || ""} onChange={(e) => set("headline", e.target.value)} data-testid="popup-headline" />
        <label className="t-mono-xs" style={{ color: "var(--muted)" }}>MESSAGE</label>
        <textarea className="t-body outline-none" style={{ ...field, height: 90, padding: 15 }} value={form.body || ""} onChange={(e) => set("body", e.target.value)} />
        <label className="t-mono-xs" style={{ color: "var(--muted)" }}>BUTTON</label>
        <input className="t-mono-sm outline-none" style={field} value={form.button || ""} onChange={(e) => set("button", e.target.value)} />
        <label className="t-mono-xs" style={{ color: "var(--muted)" }}>PHOTO (IMAGE PATH OR URL)</label>
        <input className="t-mono-sm outline-none" style={field} value={form.image || ""} onChange={(e) => set("image", e.target.value)} />
        <label className="t-mono-xs" style={{ color: "var(--muted)" }}>SHOW AFTER (SECONDS ON THE SITE)</label>
        <input type="number" min={4} max={120} className="t-mono-sm outline-none" style={{ ...field, width: 140 }} value={form.delay_seconds ?? 12} onChange={(e) => set("delay_seconds", e.target.value)} />
        <p className="t-mono-xs" style={{ color: "var(--muted)", lineHeight: 1.7 }}>
          IT ALSO OPENS WHEN SOMEONE SCROLLS HALFWAY DOWN A PAGE, OR MOVES TO LEAVE ON DESKTOP. EACH VISITOR SEES IT ONCE PER VISIT, AND NOT AGAIN FOR 14 DAYS IF THEY CLOSE IT. PEOPLE ALREADY ON THE LIST NEVER SEE IT.
        </p>
        <div className="flex items-center gap-[20px] mt-[10px]">
          <button className="btn-primary" style={{ height: 48, padding: "0 28px" }} onClick={save} data-testid="popup-save">SAVE POPUP</button>
          <a href="/?popup=1" target="_blank" rel="noreferrer" className="t-mono-xs" style={{ textDecoration: "underline" }}>PREVIEW ON THE SITE ↗</a>
          {msg && <span className="t-mono-xs">{msg}</span>}
        </div>
      </div>
    </div>
  );
}

function SubscribersPanel({ settings, onSaved }) {
  const [data, setData] = useState(null);
  const [q, setQ] = useState("");
  const [channel, setChannel] = useState("");
  const [page, setPage] = useState(1);
  const [log, setLog] = useState(null);
  const [showPopup, setShowPopup] = useState(false);

  const load = useCallback(async () => {
    const { data: d } = await api.get("/admin/subscribers", { params: { q, channel, page, limit: 50 } });
    setData(d);
  }, [q, channel, page]);

  useEffect(() => {
    const t = setTimeout(() => load().catch(() => setData({ items: [], total: 0, stats: {} })), 250);
    return () => clearTimeout(t);
  }, [load]);

  const exportCsv = async () => {
    const res = await api.get("/admin/subscribers/export", { params: { q, channel }, responseType: "blob" });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement("a");
    a.href = url;
    a.download = `morro-subscribers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const remove = async (s) => {
    if (!window.confirm(`Delete ${s.email} and all of their data? Use this for "delete my data" requests. It can't be undone.`)) return;
    await api.delete(`/admin/subscribers/${s.id}`);
    load();
  };

  const openLog = async (s) => {
    const { data: d } = await api.get(`/admin/subscribers/${s.id}/consents`);
    setLog(d);
  };

  const st = data?.stats || {};
  const pages = data ? Math.max(1, Math.ceil(data.total / 50)) : 1;
  const filters = [["", "ALL"], ["email", "EMAIL"], ["sms", "TEXT"], ["customers", "CUSTOMERS"], ["unsubscribed", "UNSUBSCRIBED"]];
  const smsLabel = (s) => ({ subscribed: "TEXT ON", pending: "TEXT ON", unsubscribed: "TEXT OFF" }[s.sms_status] || "");

  return (
    <div data-testid="subscribers-panel">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-[10px] mb-[20px]">
        <Stat label="EMAIL SUBSCRIBERS" value={st.email ?? "—"} />
        <Stat label="TEXT SUBSCRIBERS" value={st.sms ?? "—"} />
        <Stat label="NEW THIS WEEK" value={st.new_week ?? "—"} />
        <Stat label="CUSTOMERS ON THE LIST" value={st.customers ?? "—"} />
      </div>
      {(st.by_source || []).length > 0 && (
        <p className="t-mono-xs mb-[30px]" style={{ color: "var(--muted)", lineHeight: 1.8 }} data-testid="by-source">
          WHERE THEY JOINED: {st.by_source.map((b) => `${(SOURCE_LABELS[b.source] || b.source).toUpperCase()} ${b.count}`).join(" · ")}
        </p>
      )}

      <button className="t-mono-sm mb-[20px]" style={{ textDecoration: "underline", textUnderlineOffset: 3 }} onClick={() => setShowPopup((v) => !v)} data-testid="popup-settings-toggle">
        {showPopup ? "− HIDE POPUP SETTINGS" : "+ EDIT SIGNUP POPUP"}
      </button>
      {showPopup && <div className="mb-[40px]"><PopupSettings settings={settings} onSaved={onSaved} /></div>}

      <div className="flex flex-col md:flex-row md:items-center gap-[15px] mb-[15px]">
        <input className="t-mono-sm outline-none flex-1" style={field} placeholder="SEARCH EMAIL OR PHONE" value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1); }} data-testid="subscriber-search" />
        <button className="btn-secondary" style={{ height: 52, padding: "0 22px", fontSize: 12 }} onClick={exportCsv} data-testid="subscriber-export">EXPORT CSV</button>
      </div>
      <div className="flex flex-wrap gap-[18px] mb-[20px]">
        {filters.map(([v, label]) => (
          <button key={v} className="t-mono-xs" style={{ color: channel === v ? "var(--ink)" : "var(--muted)", textDecoration: channel === v ? "underline" : "none", textUnderlineOffset: 3 }}
            onClick={() => { setChannel(v); setPage(1); }}>{label}</button>
        ))}
        <span className="t-mono-xs ml-auto" style={{ color: "var(--muted)" }}>{data ? `${data.total} PEOPLE` : ""}</span>
      </div>

      {data && data.items.length === 0 && (
        <p className="t-body" style={{ color: "var(--muted)" }} data-testid="subscribers-empty">
          {q || channel ? "No one matches that search." : "No one has joined yet. Signups from the popup, drop page, footer and checkout land here."}
        </p>
      )}
      {data?.items.map((s) => (
        <div key={s.id} className="flex flex-col md:flex-row md:items-center gap-[6px] md:gap-[15px] py-[14px]" style={{ borderTop: "1px solid var(--hairline)" }} data-testid="subscriber-row">
          <div className="flex-1 min-w-0">
            <p className="t-mono-sm truncate">
              {s.email}
              {s.email_status === "unsubscribed" && <span style={{ color: "var(--muted)" }}> — UNSUBSCRIBED</span>}
            </p>
            <p className="t-mono-xs mt-[3px]" style={{ color: "var(--muted)" }}>
              {[s.phone, smsLabel(s), (SOURCE_LABELS[s.first_source] || s.first_source || "").toUpperCase(),
                s.is_customer ? `CUSTOMER · ${s.orders_count} ORDER${s.orders_count === 1 ? "" : "S"}` : "",
                ...(s.tags || []).filter((t) => t.startsWith("restock:")).map((t) => t.replace("restock:", "WANTS ").toUpperCase()),
                s.utm?.utm_source ? `VIA ${s.utm.utm_source.toUpperCase()}` : ""].filter(Boolean).join(" · ")}
            </p>
          </div>
          <span className="t-mono-xs shrink-0" style={{ color: "var(--muted)" }}>{new Date(s.created_at).toLocaleDateString()}</span>
          <button className="t-mono-xs shrink-0 text-left" onClick={() => openLog(s)}>CONSENT</button>
          <button className="t-mono-xs shrink-0 text-left" style={{ color: "var(--muted)" }} onClick={() => remove(s)}>DELETE</button>
        </div>
      ))}
      {pages > 1 && (
        <div className="flex items-center gap-[20px] mt-[20px]">
          <button className="t-mono-xs" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← PREV</button>
          <span className="t-mono-xs" style={{ color: "var(--muted)" }}>PAGE {page} / {pages}</span>
          <button className="t-mono-xs" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>NEXT →</button>
        </div>
      )}

      {log && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-[20px]" style={{ background: "rgba(0,0,0,.5)" }} onClick={() => setLog(null)}>
          <div className="w-full max-w-[620px] max-h-[80vh] overflow-y-auto p-[28px]" style={{ background: "var(--paper)" }} onClick={(e) => e.stopPropagation()} data-testid="consent-log">
            <div className="flex justify-between items-baseline mb-[20px]">
              <p className="font-display" style={{ fontSize: 20 }}>CONSENT RECORD</p>
              <button className="t-mono-xs" onClick={() => setLog(null)}>CLOSE</button>
            </div>
            <p className="t-mono-xs mb-[20px]" style={{ color: "var(--muted)" }}>{log.email}</p>
            {log.consents.map((c, i) => (
              <div key={i} className="py-[12px]" style={{ borderTop: "1px solid var(--hairline)" }}>
                <p className="t-mono-xs">{c.channel.toUpperCase()} · {c.action === "opt_in" ? "OPTED IN" : "OPTED OUT"} · {new Date(c.at).toLocaleString()}</p>
                <p className="t-mono-xs mt-[4px]" style={{ color: "var(--muted)" }}>{[c.source, c.page, c.phone, c.ip].filter(Boolean).join(" · ")}</p>
                {c.text && <p className="mt-[6px]" style={{ fontSize: 12, lineHeight: 1.6 }}>“{c.text}”</p>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Admin() {
  usePageTitle("Studio");
  const [auth, setAuth] = useState(null);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [settings, setSettings] = useState(null);
  const [tab, setTab] = useState(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    return ["dropmode", "orders", "subscribers"].includes(t) ? t : "products";
  });
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const { refreshSettings } = useStore();

  const load = async () => {
    try {
      const [{ data: prods }, { data: ords }, { data: st }] = await Promise.all([
        api.get("/products"),
        api.get("/orders").catch(() => ({ data: [] })),
        api.get("/admin/settings").catch(() => ({ data: {} })),
      ]);
      setProducts(prods);
      setOrders(ords);
      setSettings(st);
    } catch { /* handled below */ }
  };

  useEffect(() => {
    api.get("/auth/me")
      .then(({ data }) => { setAuth(data); load(); })
      .catch(() => navigate("/account"));
  }, [navigate]);

  if (!auth || !settings) return <div style={{ paddingTop: 120 }} data-testid="admin-loading" />;

  const startEdit = (p) => {
    setEditing(p);
    setForm({
      name: p.name, category: p.category, price: p.price, description: p.description || "",
      details: (p.details || []).join("\n"), images: (p.images || []).join("\n"),
      colors: (p.colors || []).join(", "), color_hexes: (p.color_hexes || []).join(", "),
      sizes: (p.sizes || []).join(","), collections: p.collections || [], sold_out: p.sold_out,
    });
    setTab("edit");
  };

  const save = async (e) => {
    e.preventDefault();
    setError("");
    const payload = {
      name: form.name, category: form.category, price: parseFloat(form.price) || 0,
      description: form.description,
      details: form.details.split("\n").map((s) => s.trim()).filter(Boolean),
      images: form.images.split("\n").map((s) => s.trim()).filter(Boolean),
      colors: form.colors.split(",").map((s) => s.trim()).filter(Boolean),
      color_hexes: form.color_hexes.split(",").map((s) => s.trim()).filter(Boolean),
      sizes: form.sizes.split(",").map((s) => s.trim()).filter(Boolean),
      collections: form.collections, sold_out: form.sold_out,
    };
    try {
      if (editing) {
        await api.put(`/products/${editing.id}`, payload);
      } else {
        await api.post("/products", payload);
      }
      setEditing(null);
      setForm(EMPTY);
      setTab("products");
      load();
    } catch (err) {
      setError(typeof err.response?.data?.detail === "string" ? err.response.data.detail : "SAVE FAILED");
    }
  };

  const remove = async (id) => {
    if (!window.confirm("Remove this product?")) return;
    await api.delete(`/products/${id}`);
    load();
  };

  const logout = async () => {
    await api.post("/auth/logout").catch(() => {});
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    await refreshSettings();
    navigate("/account");
  };

  const toggleCollection = (c) => {
    setForm((f) => ({
      ...f,
      collections: f.collections.includes(c) ? f.collections.filter((x) => x !== c) : [...f.collections, c],
    }));
  };

  return (
    <div className="px-[20px] md:px-[40px] pt-[40px] pb-[80px]" data-testid="admin-page">
      <div className="flex items-baseline justify-between pb-[15px] mb-[40px]" style={{ borderBottom: "1px solid var(--ink)" }}>
        <h1 className="font-display" style={{ fontSize: 32 }}>STUDIO</h1>
        <div className="flex flex-wrap justify-end gap-x-[25px] gap-y-[10px]">
          <button data-testid="admin-tab-products" className="t-mono-sm" style={{ color: tab === "products" || tab === "edit" ? "var(--ink)" : "var(--muted)" }} onClick={() => { setTab("products"); setEditing(null); }}>PRODUCTS</button>
          <button data-testid="admin-tab-orders" className="t-mono-sm" style={{ color: tab === "orders" ? "var(--ink)" : "var(--muted)" }} onClick={() => setTab("orders")}>ORDERS</button>
          <button data-testid="admin-tab-subscribers" className="t-mono-sm" style={{ color: tab === "subscribers" ? "var(--ink)" : "var(--muted)" }} onClick={() => setTab("subscribers")}>SUBSCRIBERS</button>
          <button data-testid="admin-tab-dropmode" className="t-mono-sm" style={{ color: tab === "dropmode" ? "var(--ink)" : "var(--muted)" }} onClick={() => setTab("dropmode")}>DROP MODE</button>
          <button data-testid="admin-logout" className="t-mono-sm" style={{ color: "var(--muted)" }} onClick={logout}>SIGN OUT</button>
        </div>
      </div>

      {tab === "dropmode" && <DropModePanel settings={settings} onSaved={setSettings} />}
      {tab === "subscribers" && <SubscribersPanel settings={settings} onSaved={setSettings} />}

      {tab === "products" && (
        <>
          <button data-testid="admin-new-product" className="btn-secondary mb-[30px]" style={{ height: 44, fontSize: 12 }}
            onClick={() => { setEditing(null); setForm(EMPTY); setTab("edit"); }}>
            + ADD PRODUCT
          </button>
          <div>
            {products.map((p) => (
              <div key={p.id} className="flex items-center gap-[15px] py-[15px]" style={{ borderTop: "1px solid var(--hairline)" }} data-testid={`admin-product-${p.slug}`}>
                <div style={{ width: 45, height: 56, background: "var(--flatlay)" }} className="shrink-0">
                  {p.images[0] && <img src={thumb(p.images[0])} alt="" className="w-full h-full object-cover" loading="lazy" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="t-mono-sm truncate">{p.name}{p.sold_out && <span style={{ color: "var(--muted)" }}> — SOLD OUT</span>}</p>
                  <p className="t-mono-xs" style={{ color: "var(--muted)" }}>{p.category} · ${p.price.toFixed(2)} · {(p.collections || []).join(", ") || "no collection"}</p>
                </div>
                <button data-testid={`admin-edit-${p.slug}`} className="t-mono-xs shrink-0" onClick={() => startEdit(p)}>EDIT</button>
                <button data-testid={`admin-delete-${p.slug}`} className="t-mono-xs shrink-0" style={{ color: "var(--muted)" }} onClick={() => remove(p.id)}>REMOVE</button>
              </div>
            ))}
          </div>
        </>
      )}

      {tab === "orders" && (
        <div>
          {!orders.some((o) => o.payment_status === "paid") &&<p className="t-body" style={{ color: "var(--muted)" }} data-testid="orders-empty">No orders yet.</p>}
          {orders.filter((o) => o.payment_status === "paid").map((o) => {
            const a = o.shipping?.address || {};
            return (
              <div key={o.id} className="py-[15px]" style={{ borderTop: "1px solid var(--hairline)" }} data-testid={`order-${o.id}`}>
                <div className="flex justify-between gap-[15px]">
                  <span className="t-mono-sm">{o.order_number || "ORDER"} · ${o.amount?.toFixed(2)} USD — PAID</span>
                  <span className="t-mono-xs" style={{ color: "var(--muted)" }}>{new Date(o.paid_at || o.created_at).toLocaleString()}</span>
                </div>
                <p className="t-mono-xs mt-[5px]">
                  {(o.items || []).map((i) => `${i.name} (${i.size}) x${i.qty}`).join(" · ")}
                </p>
                <p className="t-mono-xs mt-[8px]" style={{ color: "var(--muted)", lineHeight: 1.7 }}>
                  {[o.customer_name, o.customer_email, o.customer_phone].filter(Boolean).join(" · ")}
                  {o.shipping && <><br />SHIP TO: {[o.shipping.name, a.line1, a.line2, [a.city, a.state, a.postal_code].filter(Boolean).join(" "), a.country].filter(Boolean).join(", ")}</>}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {tab === "edit" && (
        <form onSubmit={save} className="max-w-[560px] flex flex-col gap-[15px]" data-testid="product-form">
          <SectionTitle>{editing ? "EDIT PRODUCT" : "NEW PRODUCT"}</SectionTitle>
          <input data-testid="form-name" required placeholder="PRODUCT NAME" className="t-mono-sm bg-transparent outline-none" style={field}
            value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-[15px]">
            <select data-testid="form-category" className="t-mono-sm bg-white outline-none" style={field}
              value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c.toUpperCase()}</option>)}
            </select>
            <input data-testid="form-price" required type="number" step="0.01" min="0" placeholder="PRICE (USD)" className="t-mono-sm bg-transparent outline-none" style={field}
              value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
          </div>
          <textarea data-testid="form-description" placeholder="DESCRIPTION" className="t-mono-sm bg-transparent outline-none pt-[15px]" style={{ ...field, height: 90 }}
            value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <textarea data-testid="form-details" placeholder="DETAILS — ONE PER LINE" className="t-mono-sm bg-transparent outline-none pt-[15px]" style={{ ...field, height: 110 }}
            value={form.details} onChange={(e) => setForm({ ...form, details: e.target.value })} />
          <textarea data-testid="form-images" required placeholder="IMAGE URLS — ONE PER LINE" className="t-mono-sm bg-transparent outline-none pt-[15px]" style={{ ...field, height: 110 }}
            value={form.images} onChange={(e) => setForm({ ...form, images: e.target.value })} />
          <div className="grid grid-cols-2 gap-[15px]">
            <input data-testid="form-colors" placeholder="COLORS — COMMA SEPARATED" className="t-mono-sm bg-transparent outline-none" style={field}
              value={form.colors} onChange={(e) => setForm({ ...form, colors: e.target.value })} />
            <input data-testid="form-color-hexes" placeholder="COLOR HEX CODES — COMMA SEPARATED" className="t-mono-sm bg-transparent outline-none" style={field}
              value={form.color_hexes} onChange={(e) => setForm({ ...form, color_hexes: e.target.value })} />
          </div>
          <input data-testid="form-sizes" placeholder="SIZES — COMMA SEPARATED (S,M,L,XL)" className="t-mono-sm bg-transparent outline-none" style={field}
            value={form.sizes} onChange={(e) => setForm({ ...form, sizes: e.target.value })} />
          <div className="flex flex-wrap gap-[20px] items-center">
            {COLLECTIONS.map(([key, label]) => (
              <label key={key} className="t-mono-xs flex items-center gap-[8px] cursor-pointer" data-testid={`form-collection-${key}`}>
                <input type="checkbox" checked={form.collections.includes(key)} onChange={() => toggleCollection(key)} style={{ accentColor: "#111" }} />
                {label}
              </label>
            ))}
            <label className="t-mono-xs flex items-center gap-[8px] cursor-pointer" data-testid="form-sold-out">
              <input type="checkbox" checked={form.sold_out} onChange={(e) => setForm({ ...form, sold_out: e.target.checked })} style={{ accentColor: "#111" }} />
              SOLD OUT
            </label>
          </div>
          {error && <p className="t-mono-xs" data-testid="form-error">{error}</p>}
          <div className="flex gap-[15px]">
            <button data-testid="form-save" type="submit" className="btn-primary flex-1">
              {editing ? "SAVE CHANGES" : "CREATE PRODUCT"}
            </button>
            <button data-testid="form-cancel" type="button" className="btn-secondary flex-1"
              onClick={() => { setTab("products"); setEditing(null); }}>
              CANCEL
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
