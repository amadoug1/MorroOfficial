import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/store";
import { Title, Label, Notice, Pill, Toggle, PhotoField, field, area, when, errText } from "./ui";

const EMPTY = {
  subject: "", preheader: "", eyebrow: "Inner circle", headline: "", body: "", image: "",
  button_text: "Shop now", button_url: "/shop", product_ids: [], segment: "all",
  send_email: true, sms_enabled: false, sms_text: "",
};

function templates(s) {
  const label = s.drop_label || "The drop";
  const date = s.drop_display_date || "soon";
  return [
    ["DROP DATE", {
      subject: `${label} — the date is set`, preheader: `${date}. Inner Circle shops first.`, eyebrow: "Save the date",
      headline: `${label} lands ${date.split("/")[0].trim()}`,
      body: `Mark it down: ${date}.\n\nAs part of the Inner Circle you'll get early access before it opens to everyone. Watch your inbox on the day.`,
      button_text: "See what's coming", button_url: "/",
      sms_text: `${label} drops ${date}. Inner Circle gets first access — watch for our text.`,
    }],
    ["EARLY ACCESS", {
      subject: `You're in early — ${label} is open for you`, preheader: "Inner Circle access opens now, before everyone else.", eyebrow: "Early access",
      headline: "You shop first.",
      body: `${label} is open for the Inner Circle right now — before it goes public.\n\nSizes are limited and they won't be restocked once they're gone.`,
      button_text: "Shop early", button_url: "/shop",
      sms_text: `Early access is open. ${label} is live for the Inner Circle now: morroofficial.com/shop`,
    }],
    ["LIVE NOW", {
      subject: `${label} is live`, preheader: "It's out. Limited pieces, no restocks.", eyebrow: "Out now",
      headline: `${label} is live.`,
      body: "It's out. Once a size is gone, it's gone.\n\nThank you for being part of the becoming.",
      button_text: "Shop the drop", button_url: "/shop",
      sms_text: `${label} is live now: morroofficial.com/shop`,
    }],
    ["RESTOCK", {
      subject: "It's back", preheader: "The piece you wanted is back in stock — for now.", eyebrow: "Restock",
      headline: "Back in stock.",
      body: "You asked us to tell you when it came back. It's here, in limited numbers.\n\nWe'll keep it simple: first come, first served.",
      button_text: "Get yours", button_url: "/shop",
      sms_text: "It's back in stock: morroofficial.com/shop",
    }],
  ];
}

const LINKS = [["/shop", "SHOP"], ["/", "HOME / DROP PAGE"], ["/lookbook", "LOOKBOOK"]];

function segmentLabel(seg, products) {
  if (seg === "all") return "EVERYONE ON THE LIST";
  if (seg === "customers") return "PEOPLE WHO HAVE BOUGHT";
  if (seg === "not_customers") return "PEOPLE WHO HAVEN'T BOUGHT YET";
  if (seg.startsWith("restock:")) {
    const slug = seg.split(":")[1];
    return `WAITING FOR ${(products.find((p) => p.slug === slug)?.name || slug).toUpperCase()}`;
  }
  return seg;
}

export default function Send({ settings, handoff }) {
  const [c, setC] = useState(() => {
    if (handoff?.segment) {
      const p = handoff.product;
      return { ...EMPTY, ...templates(settings)[3][1], segment: handoff.segment, product_ids: p ? [p.id] : [],
        image: p?.images?.[0] || "", button_url: p ? `/product/${p.slug}` : "/shop",
        subject: p ? `${p.name} is back` : "It's back", sms_text: p ? `${p.name} is back in stock: morroofficial.com/product/${p.slug}` : EMPTY.sms_text };
    }
    return EMPTY;
  });
  const [products, setProducts] = useState([]);
  const [aud, setAud] = useState(null);
  const [html, setHtml] = useState("");
  const [history, setHistory] = useState([]);
  const [schedule, setSchedule] = useState(false);
  const [sendAt, setSendAt] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [phone, setPhone] = useState(false); // preview width
  const set = (k, v) => setC((x) => ({ ...x, [k]: v }));

  const loadHistory = useCallback(() => api.get("/admin/campaigns").then(({ data }) => setHistory(data)).catch(() => {}), []);
  useEffect(() => {
    api.get("/products", { params: { include_all: true } }).then(({ data }) => setProducts(data)).catch(() => {});
    loadHistory();
  }, [loadHistory]);
  useEffect(() => {
    api.get("/admin/campaigns/audience", { params: { segment: c.segment } }).then(({ data }) => setAud(data)).catch(() => {});
  }, [c.segment]);
  useEffect(() => {
    // Keep the preview in step while typing, without a request on every key.
    const t = setTimeout(() => api.post("/admin/campaigns/preview", c).then(({ data }) => setHtml(data.html)).catch(() => {}), 450);
    return () => clearTimeout(t);
  }, [c]);
  useEffect(() => {
    // Anything still "sending" refreshes itself until it's done.
    if (!history.some((h) => h.status === "sending")) return undefined;
    const t = setTimeout(loadHistory, 4000);
    return () => clearTimeout(t);
  }, [history, loadHistory]);

  const segments = useMemo(() => {
    const base = [["all"], ["customers"], ["not_customers"]];
    const restock = Object.keys(aud?.restock || {}).map((slug) => [`restock:${slug}`]);
    return [...base, ...restock].map(([v]) => v);
  }, [aud]);

  const smsLen = (c.sms_text.startsWith("MORRO") ? 0 : 7) + c.sms_text.length + (c.sms_text.toUpperCase().includes("STOP") ? 0 : 24);
  const emails = c.send_email ? (aud?.emails ?? 0) : 0;
  const texts = c.sms_enabled && aud?.sms_ready ? (aud?.sms ?? 0) : 0;

  const test = async () => {
    setBusy("test"); setMsg("");
    try { const { data } = await api.post("/admin/campaigns/test", { campaign: c }); setMsg(`Test sent to ${data.to}. Check your inbox (and Promotions).`); }
    catch (e) { setMsg(errText(e)); } finally { setBusy(""); }
  };

  const send = async () => {
    setMsg("");
    if (c.send_email && (!c.subject.trim() || !c.headline.trim())) { setMsg("Add a subject line and a headline first."); return; }
    if (schedule && !sendAt) { setMsg("Pick a date and time, or switch to send now."); return; }
    const whenText = schedule ? `on ${new Date(sendAt).toLocaleString()}` : "right now";
    const parts = [emails ? `${emails} email${emails === 1 ? "" : "s"}` : "", texts ? `${texts} text${texts === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ");
    if (!parts) { setMsg("No one in this audience can receive it yet."); return; }
    if (!window.confirm(`Send ${parts} ${whenText}?\n\nAudience: ${segmentLabel(c.segment, products).toLowerCase()}.\nOnce it goes out it can't be unsent.`)) return;
    setBusy("send");
    try {
      await api.post("/admin/campaigns", { campaign: c, send_at: schedule ? new Date(sendAt).toISOString() : null });
      setMsg(schedule ? `Scheduled for ${new Date(sendAt).toLocaleString()}. You can cancel it below until then.` : "Sending now. It takes about a minute per 5,000 people.");
      loadHistory();
    } catch (e) { setMsg(errText(e)); } finally { setBusy(""); }
  };

  const cancel = async (id) => {
    if (!window.confirm("Cancel this scheduled send?")) return;
    await api.post(`/admin/campaigns/${id}/cancel`).catch(() => {});
    loadHistory();
  };

  const linkChoice = LINKS.some(([v]) => v === c.button_url) || c.button_url.startsWith("/product/") ? c.button_url : "custom";

  return (
    <div data-testid="studio-send">
      <Title>SEND A DROP</Title>

      <Label>START FROM</Label>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-[8px] mb-[28px]">
        {templates(settings).map(([name, t]) => (
          <button type="button" key={name} className="t-mono-xs py-[12px] px-[10px]" style={{ border: "1px solid var(--ink)" }}
            onClick={() => setC((x) => ({ ...x, ...t }))}>{name}</button>
        ))}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-[36px]">
        <div className="flex flex-col gap-[20px]">
          <div>
            <Label>SEND TO</Label>
            <select className="t-mono-sm outline-none" style={field} value={c.segment} onChange={(e) => set("segment", e.target.value)} data-testid="send-segment">
              {segments.map((s) => <option key={s} value={s}>{segmentLabel(s, products)}</option>)}
            </select>
            <p className="t-mono-xs mt-[8px]" style={{ color: "var(--muted)" }} data-testid="send-count">
              {aud ? `${aud.emails} EMAIL${aud.emails === 1 ? "" : "S"} · ${aud.sms_ready ? `${aud.sms} CONFIRMED PHONE${aud.sms === 1 ? "" : "S"}` : `${aud.sms_pending} PHONE${aud.sms_pending === 1 ? "" : "S"} WAITING FOR TEXTS TO BE CONNECTED`}` : "…"}
            </p>
          </div>

          <Toggle on={c.send_email} onChange={(v) => set("send_email", v)} label="EMAIL" />
          {c.send_email && (
            <>
              <div><Label hint="what they see in the inbox">SUBJECT LINE</Label>
                <input className="t-mono-sm outline-none" style={field} value={c.subject} onChange={(e) => set("subject", e.target.value)} placeholder="DROP 02 IS LIVE" data-testid="send-subject" /></div>
              <div><Label hint="grey text after the subject">PREVIEW TEXT</Label>
                <input className="t-mono-sm outline-none" style={field} value={c.preheader} onChange={(e) => set("preheader", e.target.value)} placeholder="Inner Circle shops first." /></div>
              <PhotoField label="MAIN PHOTO" hint="optional" value={c.image} onChange={(v) => set("image", v)} ratio="4 / 5" />
              <div className="grid grid-cols-[minmax(0,1fr)] md:grid-cols-[1fr_2fr] gap-[20px] md:gap-[10px]">
                <div><Label>SMALL LABEL</Label>
                  <input className="t-mono-sm outline-none" style={field} value={c.eyebrow} onChange={(e) => set("eyebrow", e.target.value)} /></div>
                <div><Label>HEADLINE</Label>
                  <input className="t-mono-sm outline-none" style={field} value={c.headline} onChange={(e) => set("headline", e.target.value)} placeholder="YOU SHOP FIRST." data-testid="send-headline" /></div>
              </div>
              <div><Label hint="blank line = new paragraph">MESSAGE</Label>
                <textarea className="t-body outline-none" style={{ ...area, height: 140, fontSize: 14 }} value={c.body} onChange={(e) => set("body", e.target.value)} /></div>
              <div>
                <Label hint="up to 4">FEATURE PRODUCTS</Label>
                <div className="flex flex-wrap gap-[8px]">
                  {products.filter((p) => !p.hidden).map((p) => {
                    const on = c.product_ids.includes(p.id);
                    return (
                      <button type="button" key={p.id} className="t-mono-xs px-[10px]" style={{ minHeight: 42, border: "1px solid var(--ink)", background: on ? "var(--ink)" : "transparent", color: on ? "white" : "var(--ink)" }}
                        onClick={() => set("product_ids", on ? c.product_ids.filter((x) => x !== p.id) : [...c.product_ids, p.id].slice(0, 4))}>{p.name.toUpperCase()}</button>
                    );
                  })}
                </div>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)] md:grid-cols-2 gap-[20px] md:gap-[10px]">
                <div><Label>BUTTON</Label>
                  <input className="t-mono-sm outline-none" style={field} value={c.button_text} onChange={(e) => set("button_text", e.target.value)} /></div>
                <div><Label>BUTTON GOES TO</Label>
                  <select className="t-mono-sm outline-none" style={field} value={linkChoice} onChange={(e) => set("button_url", e.target.value === "custom" ? "https://" : e.target.value)}>
                    {LINKS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    {products.filter((p) => !p.hidden).map((p) => <option key={p.id} value={`/product/${p.slug}`}>{p.name.toUpperCase()}</option>)}
                    <option value="custom">OTHER LINK…</option>
                  </select></div>
              </div>
              {linkChoice === "custom" && <input className="t-mono-sm outline-none" style={field} value={c.button_url} onChange={(e) => set("button_url", e.target.value)} />}
            </>
          )}

          <Toggle on={c.sms_enabled} onChange={(v) => set("sms_enabled", v)} label="ALSO SEND A TEXT"
            hint={aud && !aud.sms_ready ? "Texts switch on once Twilio approves your number (see Connections). Numbers are being collected now." : "Only people who replied Y to confirm get texts."} />
          {c.sms_enabled && (
            <div>
              {aud?.sms_ready && <p className="t-mono-xs mb-[8px]" style={{ color: "var(--muted)" }}>TEXTS GO OUT 11 AM TO 9 PM NEW YORK TIME. OUTSIDE THAT, THEY WAIT UNTIL 11 AM.</p>}
              <textarea className="t-body outline-none" style={{ ...area, height: 90, fontSize: 14 }} maxLength={300} value={c.sms_text}
                onChange={(e) => set("sms_text", e.target.value)} placeholder="Drop 02 is live now: morroofficial.com/shop" />
              <p className="t-mono-xs mt-[6px]" style={{ color: smsLen > 160 ? "#B00020" : "var(--muted)" }}>
                {smsLen}/160 · "MORRO:" AND "REPLY STOP TO OPT OUT" ARE ADDED FOR YOU{smsLen > 160 ? " · OVER 160 SENDS AS 2 TEXTS (COSTS DOUBLE)" : ""}
              </p>
            </div>
          )}

          <div className="p-[18px]" style={{ background: "var(--studio)" }}>
            <div className="flex gap-[20px] mb-[12px]">
              {[[false, "SEND NOW"], [true, "SCHEDULE"]].map(([v, l]) => (
                <label key={l} className="t-mono-xs flex items-center gap-[9px] py-[10px] md:py-0 cursor-pointer">
                  <input type="radio" checked={schedule === v} onChange={() => setSchedule(v)} style={{ accentColor: "#111" }} />{l}
                </label>
              ))}
            </div>
            {schedule && (
              <div className="mb-[12px]">
                <input type="datetime-local" className="t-mono-sm outline-none" style={field} value={sendAt} onChange={(e) => setSendAt(e.target.value)} />
                {settings.drop_at && (
                  <button type="button" className="t-mono-xs mt-[8px]" style={{ textDecoration: "underline" }}
                    onClick={() => { const d = new Date(settings.drop_at); setSendAt(new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)); }}>
                    USE DROP TIME ({settings.drop_display_date || when(settings.drop_at)})
                  </button>
                )}
              </div>
            )}
            {aud?.emails_left != null && emails > aud.emails_left && (
              <p className="t-mono-xs mb-[12px]" style={{ lineHeight: 1.7, color: "#B00020" }}>THIS IS {emails} EMAILS, BUT ONLY ABOUT {aud.emails_left} OF TODAY'S FREE 100 ARE LEFT. UPGRADE RESEND OR SEND TOMORROW.</p>
            )}
            {msg && <p className="t-mono-xs mb-[12px]" style={{ lineHeight: 1.7 }} role="status" data-testid="send-msg">{msg}</p>}
            <div className="grid grid-cols-2 gap-[10px]">
              <button type="button" className="btn-secondary" style={{ height: 48, fontSize: 12, padding: "0 10px" }} onClick={test} disabled={!!busy || !c.send_email} data-testid="send-test">
                {busy === "test" ? "SENDING…" : "SEND TEST"}
              </button>
              <button type="button" className="btn-primary" style={{ height: 48, fontSize: 12, padding: "0 10px" }} onClick={send} disabled={!!busy} data-testid="send-go">
                {busy === "send" ? "…" : schedule ? "SCHEDULE" : `SEND${emails + texts ? ` TO ${emails + texts}` : ""}`}
              </button>
            </div>
          </div>
        </div>

        <div className="xl:sticky xl:top-[90px] self-start">
          <div className="flex justify-between items-baseline mb-[8px]">
            <Label>LIVE PREVIEW</Label>
            <div className="flex gap-[14px]">
              {[[false, "DESKTOP"], [true, "PHONE"]].map(([v, l]) => (
                <button type="button" key={l} className="tap t-mono-xs" style={{ color: phone === v ? "var(--ink)" : "var(--muted)", textDecoration: phone === v ? "underline" : "none" }} onClick={() => setPhone(v)}>{l}</button>
              ))}
            </div>
          </div>
          <div className="flex justify-center p-[12px]" style={{ background: "var(--flatlay)" }}>
            <iframe title="Email preview" srcDoc={html} className="bg-white" style={{ width: phone ? 375 : "100%", maxWidth: "100%", height: "min(760px, 80vh)", border: 0 }} data-testid="send-preview" />
          </div>
          {c.sms_enabled && c.sms_text && (
            <div className="mt-[12px] p-[14px]" style={{ background: "var(--flatlay)" }}>
              <Label>TEXT</Label>
              <p className="inline-block px-[14px] py-[10px]" style={{ background: "#E9E9EB", borderRadius: 16, fontSize: 14, lineHeight: 1.45, maxWidth: 300 }}>
                {(c.sms_text.trim().toUpperCase().startsWith("MORRO") ? "" : "MORRO: ") + c.sms_text.trim() + (c.sms_text.toUpperCase().includes("STOP") ? "" : " Reply STOP to opt out.")}
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="mt-[56px]">
        <Label>PAST SENDS</Label>
        {history.length === 0 && <p className="t-body" style={{ color: "var(--muted)", fontSize: 14 }}>Nothing sent yet.</p>}
        {history.map((h) => (
          <div key={h.id} className="flex flex-wrap md:flex-nowrap items-center gap-x-[12px] gap-y-[8px] py-[12px]" style={{ borderTop: "1px solid var(--hairline)" }}>
            <span className="flex-1 min-w-[200px]">
              <span className="t-mono-sm block truncate">{h.subject || h.sms_text}</span>
              <span className="t-mono-xs block" style={{ color: "var(--muted)" }}>{segmentLabel(h.segment || "all", products)}</span>
            </span>
            <Pill dark={h.status === "scheduled" || h.status === "sending"}>{h.status.toUpperCase()}</Pill>
            <span className="t-mono-xs" style={{ color: "var(--muted)" }}>
              {h.status === "scheduled" ? `FOR ${when(h.scheduled_at)}` : when(h.sent_at || h.created_at)}
              {h.results ? ` · ${h.results.emails} EMAILS${h.results.sms ? ` · ${h.results.sms} TEXTS` : ""}${h.results.email_failed ? ` · ${h.results.email_failed} FAILED` : ""}` : ""}
            </span>
            {h.status === "scheduled" && <button type="button" className="tap t-mono-xs" style={{ textDecoration: "underline" }} onClick={() => cancel(h.id)}>CANCEL</button>}
            {h.results?.sms_note && <span className="t-mono-xs w-full" style={{ color: "var(--muted)" }}>{h.results.sms_note}</span>}
            {h.results?.error && <span className="t-mono-xs w-full" style={{ color: "#B00020" }}>{h.results.error}</span>}
          </div>
        ))}
      </div>
      {!aud?.email_ready && aud && <div className="mt-[20px]"><Notice>EMAIL ISN'T CONNECTED ON THIS SERVER.</Notice></div>}
    </div>
  );
}
