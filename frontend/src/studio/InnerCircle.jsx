import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/store";
import { useScrollLock } from "@/lib/useScrollLock";
import { Title, Stat, Toggle, Notice, PhotoField, field, errText } from "./ui";

// Shows whether drop texts can go out yet, and nudges pending numbers to confirm once they can.
function TextsStatus() {
  const [a, setA] = useState(null);
  const [msg, setMsg] = useState("");
  useEffect(() => { api.get("/admin/campaigns/audience").then(({ data }) => setA(data)).catch(() => {}); }, []);
  if (!a) return null;
  if (!a.sms_ready) {
    return <Notice>TEXTS: {a.sms_pending} PHONE NUMBER{a.sms_pending === 1 ? "" : "S"} COLLECTED WITH CONSENT. TEXTING SWITCHES ON ONCE TWILIO APPROVES YOUR NUMBER (SEE CONNECTIONS). EACH PERSON THEN GETS ONE "REPLY Y TO CONFIRM" TEXT.</Notice>;
  }
  const confirm = async () => {
    if (!window.confirm(`Text ${a.sms_pending} people "Reply Y to confirm drop alerts"?`)) return;
    try { const { data } = await api.post("/admin/sms/confirm-pending"); setMsg(`Sent ${data.sent} confirmation texts.`); } catch (e) { setMsg(errText(e)); }
  };
  return (
    <Notice>
      TEXTS ARE CONNECTED · {a.sms} CONFIRMED{a.sms_pending ? ` · ${a.sms_pending} WAITING TO REPLY Y` : ""}
      {a.sms_pending > 0 && <> · <button type="button" style={{ textDecoration: "underline" }} onClick={confirm}>SEND CONFIRMATION TEXTS</button></>}
      {msg && <> · {msg}</>}
    </Notice>
  );
}

const SOURCE_LABELS = {
  popup: "Popup", "drop-page": "Drop page", home: "Home page", teaser: "Drop teaser", restock: "Restock alert",
  checkout: "Checkout", footer: "Footer", import: "Imported", other: "Other",
};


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
        <PhotoField label="PHOTO" value={form.image || ""} onChange={(v) => set("image", v)} />
        <label className="t-mono-xs" style={{ color: "var(--muted)" }}>SHOW AFTER (SECONDS ON THE SITE)</label>
        <input type="number" min={4} max={120} className="t-mono-sm outline-none" style={{ ...field, width: 140 }} value={form.delay_seconds ?? 12} onChange={(e) => set("delay_seconds", e.target.value)} />
        <p className="t-mono-xs" style={{ color: "var(--muted)", lineHeight: 1.7 }}>
          IT ALSO OPENS WHEN SOMEONE SCROLLS HALFWAY DOWN A PAGE, OR MOVES TO LEAVE ON DESKTOP. EACH VISITOR SEES IT ONCE PER VISIT, AND NOT AGAIN FOR 14 DAYS IF THEY CLOSE IT. PEOPLE ALREADY ON THE LIST NEVER SEE IT.
        </p>
        <div className="flex flex-wrap items-center gap-[20px] mt-[10px]">
          <button className="btn-primary" style={{ height: 48, padding: "0 28px" }} onClick={save} data-testid="popup-save">SAVE POPUP</button>
          <a href="/?popup=1" target="_blank" rel="noreferrer" className="t-mono-xs" style={{ textDecoration: "underline" }}>PREVIEW ON THE SITE ↗</a>
          {msg && <span className="t-mono-xs">{msg}</span>}
        </div>
      </div>
    </div>
  );
}

function SubscribersPanel({ settings, onSaved, go }) {
  const [data, setData] = useState(null);
  const [q, setQ] = useState("");
  const [channel, setChannel] = useState("");
  const [page, setPage] = useState(1);
  const [log, setLog] = useState(null);
  useScrollLock(!!log);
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
      <Title action={<button type="button" className="btn-primary shrink-0 whitespace-nowrap" style={{ height: 42, padding: "0 20px", fontSize: 12 }} onClick={() => go("send")}>SEND A DROP →</button>}>INNER CIRCLE</Title>
      <TextsStatus />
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

      <button className="tap t-mono-sm mb-[20px]" style={{ textDecoration: "underline", textUnderlineOffset: 3 }} onClick={() => setShowPopup((v) => !v)} data-testid="popup-settings-toggle">
        {showPopup ? "− HIDE POPUP SETTINGS" : "+ EDIT SIGNUP POPUP"}
      </button>
      {showPopup && <div className="mb-[40px]"><PopupSettings settings={settings} onSaved={onSaved} /></div>}

      <div className="flex flex-col md:flex-row md:items-center gap-[15px] mb-[15px]">
        <input className="t-mono-sm outline-none shrink-0 md:shrink md:flex-1" style={field} placeholder="SEARCH EMAIL OR PHONE" value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1); }} data-testid="subscriber-search" />
        <button className="btn-secondary" style={{ height: 52, padding: "0 22px", fontSize: 12 }} onClick={exportCsv} data-testid="subscriber-export">EXPORT CSV</button>
      </div>
      <div className="flex flex-wrap items-center gap-x-[18px] md:gap-y-[18px] mb-[12px] md:mb-[20px]">
        {filters.map(([v, label]) => (
          <button key={v} className="t-mono-xs py-[13px] md:py-0" style={{ color: channel === v ? "var(--ink)" : "var(--muted)", textDecoration: channel === v ? "underline" : "none", textUnderlineOffset: 3 }}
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
          <div className="flex items-center gap-[22px] md:gap-[15px]">
          <span className="t-mono-xs shrink-0" style={{ color: "var(--muted)" }}>{new Date(s.created_at).toLocaleDateString()}</span>
          <button className="tap t-mono-xs shrink-0 text-left py-[8px] md:py-0" onClick={() => openLog(s)}>CONSENT</button>
          <button className="tap t-mono-xs shrink-0 text-left py-[8px] md:py-0" style={{ color: "var(--muted)" }} onClick={() => remove(s)}>DELETE</button>
          </div>
        </div>
      ))}
      {pages > 1 && (
        <div className="flex items-center gap-[20px] mt-[20px]">
          <button className="tap t-mono-xs" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← PREV</button>
          <span className="t-mono-xs" style={{ color: "var(--muted)" }}>PAGE {page} / {pages}</span>
          <button className="tap t-mono-xs" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>NEXT →</button>
        </div>
      )}

      {log && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-[20px]" style={{ background: "rgba(0,0,0,.5)" }} onClick={() => setLog(null)}>
          <div className="w-full max-w-[620px] max-h-[80dvh] overflow-y-auto overscroll-contain p-[20px] md:p-[28px]" style={{ background: "var(--paper)", overflowWrap: "anywhere" }} onClick={(e) => e.stopPropagation()} data-lenis-prevent data-testid="consent-log">
            <div className="flex justify-between items-baseline mb-[20px]">
              <p className="font-display" style={{ fontSize: 20 }}>CONSENT RECORD</p>
              <button className="tap t-mono-xs" onClick={() => setLog(null)}>CLOSE</button>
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

export default function InnerCircle({ settings, onSettings, go }) {
  return <SubscribersPanel settings={settings} onSaved={onSettings} go={go} />;
}
