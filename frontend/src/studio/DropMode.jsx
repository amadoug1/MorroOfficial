import { useEffect, useState } from "react";
import { api } from "@/lib/store";
import { Title, Label, Toggle, PhotoField, field, errText } from "./ui";

// datetime-local works in the browser's own timezone; drop_at is stored in UTC.
const toLocalInput = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function displayDate(iso) {
  // "FRI 11 DEC / 3:00 PM EST", always in New York time.
  const d = new Date(iso);
  const tz = { timeZone: "America/New_York" };
  const wd = d.toLocaleDateString("en-US", { ...tz, weekday: "short" }).toUpperCase();
  const dd = d.toLocaleDateString("en-US", { ...tz, day: "2-digit" });
  const mon = d.toLocaleDateString("en-US", { ...tz, month: "short" }).toUpperCase();
  const time = d.toLocaleTimeString("en-US", { ...tz, hour: "numeric", minute: "2-digit" });
  const zone = d.toLocaleTimeString("en-US", { ...tz, timeZoneName: "short" }).split(" ").pop();
  return `${wd} ${dd} ${mon} / ${time} ${zone}`;
}

// On phones each number carries its own label; on desktop the row header does it.
function ShipField({ label, children }) {
  return <div className="min-w-0"><p className="md:hidden t-mono-xs mb-[5px]" style={{ color: "var(--muted)" }}>{label}</p>{children}</div>;
}

export default function DropMode({ settings, onSettings }) {
  const [form, setForm] = useState(settings);
  const [msg, setMsg] = useState("");
  const [saveMsg, setSaveMsg] = useState("");
  const [switching, setSwitching] = useState(false);
  useEffect(() => setForm(settings), [settings]);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const live = settings.drop_live;
  const expired = settings.drop_mode && !live;
  const status = live
    ? "ON — VISITORS SEE THE COUNTDOWN. ONLY PEOPLE WITH THE EARLY-ACCESS PASSWORD CAN SHOP."
    : expired ? "ON, BUT THE DROP TIME HAS PASSED, SO THE STORE IS OPEN. SET A NEW TIME TO LOCK IT AGAIN."
      : "OFF — THE STORE IS OPEN TO EVERYONE.";

  const flip = async (on) => {
    setMsg(""); setSwitching(true);
    const update = { drop_mode: on };
    let cleared = false;
    if (on && form.drop_at && new Date(form.drop_at) <= new Date()) { update.drop_at = ""; cleared = true; }
    try {
      const { data } = await api.put("/settings", update);
      onSettings(data);
      setMsg(on ? `DROP MODE IS ON — THE STORE IS LOCKED.${cleared ? " THE OLD DROP TIME HAD PASSED, SO IT WAS CLEARED." : ""}` : "DROP MODE IS OFF — THE STORE IS OPEN.");
    } catch { setMsg("COULDN'T SWITCH — CHECK YOU'RE STILL SIGNED IN."); } finally { setSwitching(false); }
  };

  const save = async () => {
    setSaveMsg("");
    const { drop_label, drop_at, drop_display_date, drop_password, shipping_options, teasers } = form;
    try {
      const { data } = await api.put("/settings", { drop_label, drop_at, drop_display_date, drop_password, shipping_options, teasers });
      onSettings(data);
      setSaveMsg("SAVED");
    } catch (e) { setSaveMsg(errText(e, "SAVE FAILED — CHECK YOU'RE STILL SIGNED IN.")); }
  };

  const setTeaser = (i, key, val) => {
    const teasers = [...(form.teasers || [])];
    while (teasers.length < 4) teasers.push({ number: `00${teasers.length + 1}`, label: "CLASSIFIED", image: "" });
    teasers[i] = { ...teasers[i], [key]: val };
    set("teasers", teasers);
  };

  return (
    <div className="max-w-[680px]" data-testid="drop-mode-panel">
      <Title>DROP MODE</Title>
      <p data-testid="dm-status" className="t-mono-xs py-[12px] px-[14px] mb-[6px]"
        style={{ background: live ? "var(--ink)" : "var(--studio)", color: live ? "white" : "var(--ink)", lineHeight: 1.7 }}>STATUS: {status}</p>
      <Toggle on={!!settings.drop_mode} onChange={(v) => !switching && flip(v)} label={`DROP MODE: ${settings.drop_mode ? "ON" : "OFF"}`}
        hint="Locks the store behind a countdown page until the drop time." testid="drop-mode-toggle" />
      {msg && <p className="t-mono-xs mt-[8px]" data-testid="dm-switch-msg">{msg}</p>}

      <div className="flex flex-col gap-[18px] mt-[26px]">
        <div className="grid grid-cols-[minmax(0,1fr)] md:grid-cols-[1fr_1.3fr] gap-[14px]">
          <div><Label>DROP NAME</Label>
            <input data-testid="dm-drop-label" className="t-mono-sm outline-none" style={field} value={form.drop_label || ""} onChange={(e) => set("drop_label", e.target.value)} placeholder="DROP 02" /></div>
          <div><Label hint="your time zone">STORE OPENS AT</Label>
            <input data-testid="dm-drop-at" type="datetime-local" className="t-mono-sm outline-none" style={field} value={toLocalInput(form.drop_at)}
              onChange={(e) => {
                const iso = e.target.value ? new Date(e.target.value).toISOString() : "";
                setForm((f) => ({ ...f, drop_at: iso, drop_display_date: iso ? displayDate(iso) : f.drop_display_date }));
              }} /></div>
        </div>
        <div><Label hint="filled in for you from the time above; edit if you like">DATE SHOWN ON THE SITE</Label>
          <input data-testid="dm-display-date" className="t-mono-sm outline-none" style={field} value={form.drop_display_date || ""} onChange={(e) => set("drop_display_date", e.target.value)} /></div>
        <p className="t-mono-xs" style={{ color: "var(--muted)", lineHeight: 1.7 }}>AT THAT MOMENT THE COUNTDOWN ENDS AND THE STORE OPENS BY ITSELF. NOTHING TO CLICK ON THE DAY.</p>
        <div><Label hint="lets VIPs shop before the drop time">EARLY-ACCESS PASSWORD</Label>
          <input data-testid="dm-password" className="t-mono-sm outline-none" style={field} value={form.drop_password || ""} onChange={(e) => set("drop_password", e.target.value)} placeholder="NONE" /></div>
        <div>
          <Label hint="what customers choose from at checkout">SHIPPING OPTIONS</Label>
          <div className="hidden md:grid grid-cols-[1fr_90px_60px_60px_28px] gap-[8px] t-mono-xs mb-[6px]" style={{ color: "var(--muted)" }}>
            <span>NAME</span><span>PRICE $</span><span>MIN DAYS</span><span>MAX DAYS</span><span />
          </div>
          {(form.shipping_options || []).map((o, i) => {
            const upd = (k, v) => set("shipping_options", form.shipping_options.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
            const num = (v, f) => (v === "" ? null : f(v));
            return (
              <div key={i} className="grid grid-cols-[1.3fr_1fr_1fr_36px] md:grid-cols-[1fr_90px_60px_60px_28px] items-end gap-[8px] mb-[22px] md:mb-[8px]">
                <input className="t-mono-sm outline-none col-span-4 md:col-span-1" style={field} value={o.name || ""} onChange={(e) => upd("name", e.target.value)} aria-label="Shipping name" />
                <ShipField label="PRICE $"><input type="number" step="0.01" min="0" className="t-mono-sm outline-none" style={field} value={o.amount ?? ""} onChange={(e) => upd("amount", num(e.target.value, parseFloat))} aria-label="Price" /></ShipField>
                <ShipField label="MIN DAYS"><input type="number" min="1" className="t-mono-sm outline-none" style={field} value={o.min_days ?? ""} onChange={(e) => upd("min_days", num(e.target.value, (v) => parseInt(v, 10)))} aria-label="Minimum business days" /></ShipField>
                <ShipField label="MAX DAYS"><input type="number" min="1" className="t-mono-sm outline-none" style={field} value={o.max_days ?? ""} onChange={(e) => upd("max_days", num(e.target.value, (v) => parseInt(v, 10)))} aria-label="Maximum business days" /></ShipField>
                <button type="button" className="t-mono-sm" style={{ height: 48 }} aria-label="Remove option" onClick={() => set("shipping_options", form.shipping_options.filter((_, j) => j !== i))}>×</button>
              </div>
            );
          })}
          {(form.shipping_options || []).length < 5 && (
            <button type="button" className="tap t-mono-xs mt-[4px]" style={{ textDecoration: "underline" }}
              onClick={() => set("shipping_options", [...(form.shipping_options || []), { name: "", amount: 8.99, min_days: null, max_days: null }])}>+ ADD OPTION</button>
          )}
          <p className="t-mono-xs mt-[8px]" style={{ color: "var(--muted)" }}>DAYS ARE BUSINESS DAYS, SHOWN AT CHECKOUT. NO OPTIONS = FREE SHIPPING.</p>
        </div>

        <p className="t-mono-sm mt-[18px] pt-[14px]" style={{ borderTop: "1px solid var(--hairline)" }}>TEASER TILES ON THE COUNTDOWN PAGE</p>
        {[0, 1, 2, 3].map((i) => {
          const t = (form.teasers || [])[i] || { number: `00${i + 1}`, label: "", image: "" };
          return (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)] md:grid-cols-[1fr_1.4fr] gap-[14px] items-start pb-[14px]" style={{ borderBottom: "1px solid var(--hairline)" }}>
              <div className="grid grid-cols-[70px_1fr] gap-[8px]">
                <input data-testid={`dm-teaser-number-${i}`} aria-label="Tile number" className="t-mono-sm outline-none" style={field} value={t.number} onChange={(e) => setTeaser(i, "number", e.target.value)} />
                <input data-testid={`dm-teaser-label-${i}`} aria-label="Tile label" className="t-mono-sm outline-none" style={field} value={t.label} placeholder="SOON / CLASSIFIED" onChange={(e) => setTeaser(i, "label", e.target.value)} />
              </div>
              <PhotoField value={t.image} onChange={(v) => setTeaser(i, "image", v)} hint="shown blurred" testid={`dm-teaser-image-${i}`} />
            </div>
          );
        })}

        <div className="flex flex-wrap items-center gap-[16px] mt-[6px]">
          <button data-testid="dm-save" type="button" className="btn-primary" style={{ height: 50, padding: "0 34px" }} onClick={save}>SAVE</button>
          {saveMsg && <span className="t-mono-xs" data-testid="dm-save-msg">{saveMsg}</span>}
          <a href="/" target="_blank" rel="noreferrer" className="tap t-mono-xs ml-auto" style={{ textDecoration: "underline" }}>PREVIEW THE COUNTDOWN ↗</a>
        </div>
      </div>
    </div>
  );
}
