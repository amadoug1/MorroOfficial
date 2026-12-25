import { useEffect, useState } from "react";
import { api } from "@/lib/store";
import { Title, Label, Notice, PhotoField, field, area, errText } from "./ui";

// Defaults match what's built into the site, so an empty field means "use the original".
export const CONTENT_DEFAULTS = {
  hero_tag: "[ OUT NOW ]",
  hero_title: "MORRO ARCHIVE HOODIE",
  hero_body: "The MORRO Archive Hoodie. Faded black, slightly oversized with a cropped feel. The art of becoming starts here.",
  hero_button: "SHOP NOW",
  hero_image: "/brand/02-hero-mobile.jpg",
  hero_footnote: "001 — MORRO ARCHIVE HOODIE · FADED BLACK · LOOKS 01—14",
  brand_paragraph: "MORRO is about growth, evolution and becoming a better version of yourself. It's built for individuality and ambition, and for anyone who knows their past doesn't define their future. You're always becoming something greater.",
  about_headline: "THE ART OF BECOMING",
  about_quote: "YOUR PAST DOESN'T DEFINE YOUR FUTURE.",
  about_image: "/brand/lookbook-05.jpg",
};

function Section({ title, link, children }) {
  return (
    <section className="mb-[44px]">
      <div className="flex justify-between items-baseline mb-[16px] pb-[8px]" style={{ borderBottom: "1px solid var(--hairline)" }}>
        <p className="t-mono-sm">{title}</p>
        {link && <a href={link} target="_blank" rel="noreferrer" className="tap t-mono-xs" style={{ textDecoration: "underline" }}>VIEW ↗</a>}
      </div>
      <div className="flex flex-col gap-[16px]">{children}</div>
    </section>
  );
}

export default function Content({ settings, onSettings }) {
  const start = () => ({ ...CONTENT_DEFAULTS, ...Object.fromEntries(Object.entries(settings.content || {}).filter(([, v]) => v)) });
  const [c, setC] = useState(start);
  const [announcement, setAnnouncement] = useState(settings.announcement_text || "");
  const [wild, setWild] = useState(settings.wild_images || ["", "", ""]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setC(start()); setAnnouncement(settings.announcement_text || ""); setWild(settings.wild_images || ["", "", ""]); }, [settings]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k, v) => setC((x) => ({ ...x, [k]: v }));
  const text = (k, label, hint, big) => (
    <div>
      <Label hint={hint}>{label}</Label>
      {big
        ? <textarea className="t-body outline-none" style={{ ...area, fontSize: 14 }} value={c[k]} onChange={(e) => set(k, e.target.value)} />
        : <input className="t-mono-sm outline-none" style={field} value={c[k]} onChange={(e) => set(k, e.target.value)} />}
      {c[k] !== CONTENT_DEFAULTS[k] && (
        <button type="button" className="tap t-mono-xs mt-[10px]" style={{ color: "var(--muted)" }} onClick={() => set(k, CONTENT_DEFAULTS[k])}>RESET TO ORIGINAL</button>
      )}
    </div>
  );

  const save = async () => {
    setBusy(true); setMsg("");
    // Store only what differs from the built-in text, so future site updates still flow through.
    const content = Object.fromEntries(Object.entries(c).filter(([k, v]) => v && v !== CONTENT_DEFAULTS[k]));
    try {
      const { data } = await api.put("/settings", { content, announcement_text: announcement, wild_images: wild });
      onSettings(data);
      setMsg("Saved. The site shows the new content now.");
    } catch (e) { setMsg(errText(e, "Couldn't save. Check you're still signed in.")); } finally { setBusy(false); }
  };

  return (
    <div className="max-w-[720px]" data-testid="studio-content">
      <Title>SITE CONTENT</Title>
      <p className="t-body mb-[30px]" style={{ color: "var(--muted)", fontSize: 14 }}>
        Change the words and photos on the site. Products have their own section; the signup popup is under Inner Circle.
      </p>

      <Section title="ANNOUNCEMENT BAR" link="/">
        <div><Label hint="the thin strip at the very top">TEXT</Label>
          <input className="t-mono-sm outline-none" style={field} value={announcement} onChange={(e) => setAnnouncement(e.target.value)} data-testid="content-announcement" /></div>
      </Section>

      <Section title="HOMEPAGE — TOP" link="/">
        <PhotoField label="BIG PHOTO" value={c.hero_image} onChange={(v) => set("hero_image", v)} ratio="4 / 5" />
        {text("hero_tag", "SMALL LABEL")}
        {text("hero_title", "HEADLINE")}
        {text("hero_body", "TEXT UNDER THE HEADLINE", null, true)}
        {text("hero_button", "BUTTON")}
        {text("hero_footnote", "SMALL PRINT", "bottom corner, desktop only")}
      </Section>

      <Section title="BRAND STATEMENT" link="/about">
        {text("brand_paragraph", "STATEMENT", "shown on the homepage and the about page", true)}
      </Section>

      <Section title="ABOUT PAGE" link="/about">
        {text("about_headline", "HEADLINE")}
        {text("about_quote", "QUOTE LINE")}
        <PhotoField label="PHOTO" value={c.about_image} onChange={(v) => set("about_image", v)} ratio="3 / 2" />
      </Section>

      <Section title="IN THE WILD — HOMEPAGE PHOTOS" link="/">
        {[0, 1, 2].map((i) => (
          <PhotoField key={i} label={`LIFESTYLE PHOTO ${i + 1}`} value={wild[i] || ""} ratio="4 / 5"
            onChange={(v) => setWild((w) => { const n = [...(w || [])]; while (n.length < 3) n.push(""); n[i] = v; return n; })} />
        ))}
      </Section>

      <div className="sticky bottom-0 flex items-center gap-[16px]" style={{ paddingTop: 16, paddingBottom: "calc(16px + env(safe-area-inset-bottom))", background: "var(--paper)", borderTop: "1px solid var(--hairline)" }}>
        <button type="button" className="btn-primary" style={{ height: 50, padding: "0 34px" }} onClick={save} disabled={busy} data-testid="content-save">
          {busy ? "SAVING…" : "SAVE CONTENT"}
        </button>
        {msg && <span className="t-mono-xs" role="status">{msg}</span>}
      </div>
      {!settings.drop_mode ? null : <div className="mt-[16px]"><Notice>DROP MODE IS ON, SO VISITORS SEE THE COUNTDOWN PAGE. THESE CHANGES SHOW WHEN THE STORE OPENS.</Notice></div>}
    </div>
  );
}
