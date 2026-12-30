import { useRef, useState } from "react";
import { api } from "@/lib/store";
import { thumb } from "@/lib/img";

// Shared pieces for every Studio screen. Black, white, mono labels — same language as the site.

export const field = { border: "1px solid var(--ink)", height: 48, padding: "0 14px", background: "var(--paper)", width: "100%" };
export const area = { ...field, height: 120, padding: 14, lineHeight: 1.6 };

export const money = (v) => `$${(Number(v) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
export const when = (iso) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
export const errText = (e, fallback = "That didn't work. Try again.") =>
  (typeof e?.response?.data?.detail === "string" ? e.response.data.detail : fallback);

export function Title({ children, action }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-[20px] gap-y-[12px] pb-[14px] mb-[28px]" style={{ borderBottom: "1px solid var(--ink)" }}>
      <h1 className="font-display" style={{ fontSize: 28, lineHeight: 1 }}>{children}</h1>
      {action}
    </div>
  );
}

export function Label({ children, hint }) {
  return (
    <p className="t-mono-xs mb-[8px]" style={{ color: "var(--muted)" }}>
      {children}{hint && <span style={{ color: "var(--muted-dark)" }}> — {hint}</span>}
    </p>
  );
}

export function Stat({ label, value, sub }) {
  // Long amounts shrink on phones instead of breaking in the middle of a number.
  const size = `min(26px, calc((50vw - 50px) / ${(Math.max(3, String(value).length) * 0.8).toFixed(1)}))`;
  return (
    <div className="p-[12px] md:p-[16px] h-full" style={{ background: "var(--studio)" }}>
      <p className="t-mono-xs" style={{ color: "var(--muted)" }}>{label}</p>
      <p className="font-display mt-[6px]" style={{ fontSize: size, lineHeight: 1.1, overflowWrap: "anywhere" }}>{value}</p>
      {sub && <p className="t-mono-xs mt-[4px]" style={{ color: "var(--muted)" }}>{sub}</p>}
    </div>
  );
}

export function Toggle({ on, onChange, label, hint, testid }) {
  return (
    <div className="flex items-center justify-between gap-[20px] py-[14px]" style={{ borderTop: "1px solid var(--hairline)" }}>
      <div>
        <p className="t-mono-sm">{label}</p>
        {hint && <p className="t-mono-xs mt-[3px]" style={{ color: "var(--muted)" }}>{hint}</p>}
      </div>
      <button type="button" role="switch" aria-checked={!!on} aria-label={label} data-testid={testid} onClick={() => onChange(!on)}
        className="tap shrink-0" style={{ width: 44, height: 24, border: "1px solid var(--ink)", position: "relative", background: on ? "var(--ink)" : "transparent" }}>
        <span style={{ position: "absolute", top: 2, left: on ? 22 : 2, width: 18, height: 18, background: on ? "white" : "var(--ink)", transition: "left 200ms ease" }} />
      </button>
    </div>
  );
}

// A row of buttons where one is picked: OFF | ASK ME | AUTO.
export function Choice({ value, options, onChange, label, testid, height = 44 }) {
  return (
    <div role="group" aria-label={label} className="inline-flex shrink-0" style={{ border: "1px solid var(--ink)" }}>
      {options.map(([v, text], i) => (
        <button key={v} type="button" aria-pressed={v === value} data-testid={testid && `${testid}-${v}`} onClick={() => v !== value && onChange(v)}
          className="t-mono-xs px-[14px] whitespace-nowrap" style={{ height: height - 2, borderLeft: i ? "1px solid var(--ink)" : "none", background: v === value ? "var(--ink)" : "transparent", color: v === value ? "white" : "var(--ink)" }}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function Steps({ value, min, max, onChange }) {
  const b = { width: 46, height: 46 };
  return (
    <div className="inline-flex items-center" style={{ border: "1px solid var(--ink)" }}>
      <button type="button" aria-label="Fewer" className="t-mono-sm" style={{ ...b, opacity: value > min ? 1 : 0.3 }} onClick={() => onChange(Math.max(min, value - 1))}>−</button>
      <span className="t-mono-sm text-center" aria-live="polite" style={{ width: 34 }}>{value}</span>
      <button type="button" aria-label="More" className="t-mono-sm" style={{ ...b, opacity: value < max ? 1 : 0.3 }} onClick={() => onChange(Math.min(max, value + 1))}>+</button>
    </div>
  );
}

export function Pill({ children, dark }) {
  return (
    <span className="t-mono-xs inline-block px-[7px] py-[2px] whitespace-nowrap"
      style={{ background: dark ? "var(--ink)" : "var(--studio)", color: dark ? "white" : "var(--ink)" }}>
      {children}
    </span>
  );
}

export function Tabs({ value, onChange, items }) {
  return (
    <div className="flex flex-wrap gap-x-[20px] md:gap-y-[8px] mb-[10px] md:mb-[18px]">
      {items.map(([v, label, count]) => (
        <button key={v} type="button" className="t-mono-xs py-[13px] md:py-0" onClick={() => onChange(v)}
          style={{ color: value === v ? "var(--ink)" : "var(--muted)", textDecoration: value === v ? "underline" : "none", textUnderlineOffset: 4 }}>
          {label}{count !== undefined ? ` (${count})` : ""}
        </button>
      ))}
    </div>
  );
}

export function Notice({ children, dark }) {
  return (
    <p className="t-mono-xs py-[12px] px-[14px] mb-[16px]" style={{ background: dark ? "var(--ink)" : "var(--studio)", color: dark ? "white" : "var(--ink)", lineHeight: 1.7 }}>
      {children}
    </p>
  );
}

export function Empty({ title, children }) {
  return (
    <div className="py-[40px] px-[20px] text-center" style={{ border: "1px dashed var(--muted-dark)" }}>
      <p className="t-mono-sm mb-[6px]">{title}</p>
      {children && <p className="t-body" style={{ color: "var(--muted)", fontSize: 14 }}>{children}</p>}
    </div>
  );
}

export async function uploadPhoto(file) {
  const body = new FormData();
  body.append("file", file);
  const { data } = await api.post("/admin/upload", body, { headers: { "Content-Type": "multipart/form-data" } });
  return data.url;
}

// One photo: drop or pick a file, or paste a link. Shows what's there now.
export function PhotoField({ value, onChange, label, hint, ratio = "4 / 5", testid }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const pick = async (file) => {
    if (!file) return;
    setErr("");
    setBusy(true);
    try { onChange(await uploadPhoto(file)); } catch (e) { setErr(errText(e, "Upload failed. Try a JPG or PNG.")); } finally { setBusy(false); }
  };
  return (
    <div data-testid={testid}>
      {label && <Label hint={hint}>{label}</Label>}
      <div className="flex gap-[12px] items-start">
        <button type="button" onClick={() => input.current?.click()}
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0]); }}
          className="shrink-0 flex items-center justify-center overflow-hidden"
          style={{ width: 96, aspectRatio: ratio, background: "var(--flatlay)", border: "1px dashed var(--muted-dark)" }}
          aria-label={value ? "Replace photo" : "Upload photo"}>
          {value ? <img src={thumb(value)} alt="" className="w-full h-full object-cover" /> : <span className="t-mono-xs" style={{ color: "var(--muted)" }}>{busy ? "…" : "+ PHOTO"}</span>}
        </button>
        <div className="flex-1 min-w-0 flex flex-col gap-[8px]">
          <div className="flex flex-wrap gap-[22px] md:gap-[14px]">
            <button type="button" className="tap t-mono-xs py-[6px] md:py-0" style={{ textDecoration: "underline", textUnderlineOffset: 3 }} onClick={() => input.current?.click()}>
              {busy ? "UPLOADING…" : value ? "REPLACE" : "UPLOAD"}
            </button>
            {value && <button type="button" className="tap t-mono-xs py-[6px] md:py-0" style={{ color: "var(--muted)" }} onClick={() => onChange("")}>REMOVE</button>}
          </div>
          <input className="t-mono-xs outline-none" style={{ ...field, height: 42 }} placeholder="OR PASTE A LINK"
            value={value || ""} onChange={(e) => onChange(e.target.value.trim())} />
          {err && <p className="t-mono-xs" style={{ color: "#B00020" }}>{err}</p>}
        </div>
      </div>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
    </div>
  );
}

// Several photos in order: upload many at once, move left/right, remove.
export function PhotoList({ value = [], onChange }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(0);
  const [err, setErr] = useState("");
  const add = async (files) => {
    const list = Array.from(files || []);
    if (!list.length) return;
    setErr("");
    setBusy(list.length);
    const urls = [];
    for (const f of list) {
      try { urls.push(await uploadPhoto(f)); } catch (e) { setErr(errText(e, "One photo didn't upload.")); }
      setBusy((n) => n - 1);
    }
    onChange([...value, ...urls]);
  };
  const move = (i, d) => {
    const next = [...value];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div>
      <div className="grid gap-[10px]" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(104px, 1fr))" }}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}>
        {value.map((src, i) => (
          <div key={src + i}>
            <div className="relative" style={{ aspectRatio: "4 / 5", background: "var(--flatlay)" }}>
              <img src={thumb(src)} alt="" className="w-full h-full object-cover" />
              {i === 0 && <span className="absolute top-[4px] left-[4px]"><Pill dark>MAIN</Pill></span>}
            </div>
            <div className="flex justify-between mt-[4px]">
              <button type="button" className="t-mono-xs px-[8px] py-[12px] md:p-0" aria-label="Move left" onClick={() => move(i, -1)} style={{ opacity: i ? 1 : 0.25 }}>←</button>
              <button type="button" className="t-mono-xs" style={{ color: "var(--muted)" }} onClick={() => onChange(value.filter((_, k) => k !== i))}>REMOVE</button>
              <button type="button" className="t-mono-xs px-[8px] py-[12px] md:p-0" aria-label="Move right" onClick={() => move(i, 1)} style={{ opacity: i < value.length - 1 ? 1 : 0.25 }}>→</button>
            </div>
          </div>
        ))}
        <button type="button" onClick={() => input.current?.click()} className="flex items-center justify-center text-center p-[8px]"
          style={{ aspectRatio: "4 / 5", border: "1px dashed var(--muted-dark)" }}>
          <span className="t-mono-xs" style={{ color: "var(--muted)" }}>{busy ? `UPLOADING ${busy}…` : "+ ADD PHOTOS"}</span>
        </button>
      </div>
      {err && <p className="t-mono-xs mt-[8px]" style={{ color: "#B00020" }}>{err}</p>}
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
    </div>
  );
}
