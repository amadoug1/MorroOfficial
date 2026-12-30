import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/store";
import { Title, Label, Notice, Pill, field, money, when, errText } from "./ui";

const link = { textDecoration: "underline", textUnderlineOffset: 3 };
const TEXT_STATUS = {
  NOT_SUBMITTED: "Your number is saved. Next, fill in the toll-free verification form in Twilio.",
  PENDING_REVIEW: "Twilio has your form and is reviewing it. Texts switch on by themselves once it's approved.",
  IN_REVIEW: "Twilio is reviewing your form. Texts switch on by themselves once it's approved.",
  TWILIO_REJECTED: "Twilio turned the form down. Open Twilio to see why, fix it and send it again.",
};

function Row({ name, state, on, children, action }) {
  return (
    <section className="py-[22px]" style={{ borderTop: "1px solid var(--hairline)" }} aria-label={name}>
      <div className="flex flex-wrap items-center justify-between gap-[12px]">
        <h2 className="t-mono-sm">{name}</h2>
        <div className="flex items-center gap-[14px]">{action}<Pill dark={on}>{state}</Pill></div>
      </div>
      <div className="t-body mt-[6px]" style={{ fontSize: 14, color: "var(--muted)" }}>{children}</div>
    </section>
  );
}

// Keys are typed here by the owner, encrypted on the server and never shown again.
function KeyForm({ fields, onSave, onCancel, help }) {
  const [v, setV] = useState({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    if (fields.some(([k]) => !(v[k] || "").trim())) { setErr("Fill in every box."); return; }
    setBusy(true);
    setErr("");
    try { await onSave(v); } catch (e2) { setErr(errText(e2)); setBusy(false); }
  };
  return (
    <form onSubmit={save} autoComplete="off" className="mt-[16px] p-[18px]" style={{ background: "var(--studio)", color: "var(--ink)" }}>
      <ol className="mb-[18px] pl-[18px]" style={{ listStyle: "decimal", fontSize: 14, lineHeight: 1.7 }}>{help.map((h, i) => <li key={i}>{h}</li>)}</ol>
      {fields.map(([k, label, secret]) => (
        <div key={k} className="mb-[14px]">
          <label htmlFor={`key-${k}`} className="t-mono-xs block mb-[6px]">{label}</label>
          <input id={`key-${k}`} type={secret ? "password" : "text"} autoComplete={secret ? "new-password" : "off"} autoCapitalize="off" spellCheck={false}
            className="t-mono-sm outline-none" style={field} value={v[k] || ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
        </div>
      ))}
      {err && <p className="t-mono-xs mb-[12px]" role="alert" style={{ color: "#B00020" }}>{err}</p>}
      <div className="grid grid-cols-2 gap-[10px] md:max-w-[360px]">
        <button type="button" className="btn-secondary" style={{ height: 46, fontSize: 12 }} onClick={onCancel}>CANCEL</button>
        <button type="submit" className="btn-primary" style={{ height: 46, fontSize: 12 }} disabled={busy}>{busy ? "CHECKING…" : "CONNECT"}</button>
      </div>
    </form>
  );
}

function CloverItems({ onSaved }) {
  const [items, setItems] = useState(null);
  const [products, setProducts] = useState([]);
  const [links, setLinks] = useState({});
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api.get("/admin/connections/clover/items"), api.get("/products", { params: { include_all: true } })]);
      setItems(a.data.items);
      setProducts(b.data);
      setLinks(Object.fromEntries(a.data.items.map((i) => [i.id, i.link || i.guess || null])));
    } catch (e) { setMsg(errText(e)); setItems([]); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setBusy("save");
    setMsg("");
    try { const { data } = await api.put("/admin/connections/clover/items", { links }); onSaved(data); setMsg(data.clover.error || "Saved. Stock is matched."); load(); }
    catch (e) { setMsg(errText(e)); } finally { setBusy(""); }
  };
  const add = async (p) => {
    if (!window.confirm(`Add ${p.name} to Clover, one item for each size?\n\nThen you just tap the size when you sell.`)) return;
    setBusy(p.id);
    setMsg("");
    try { const { data } = await api.post("/admin/connections/clover/add-product", { product_id: p.id }); onSaved(data); setMsg(data.made ? `Added ${data.made} to Clover.` : "Every size is already in Clover."); load(); }
    catch (e) { setMsg(errText(e)); } finally { setBusy(""); }
  };

  if (!items) return <p className="t-mono-xs mt-[14px]">LOADING CLOVER ITEMS…</p>;
  const linked = new Set(items.filter((i) => i.link).map((i) => `${i.link.product_id}|${i.link.size}`));
  const missing = products.filter((p) => (p.sizes || []).some((s) => !linked.has(`${p.id}|${s}`)));
  const guessed = items.some((i) => !i.link && i.guess);
  return (
    <div className="mt-[16px] p-[18px]" style={{ background: "var(--studio)", color: "var(--ink)" }}>
      <Label>WHAT EACH CLOVER ITEM IS</Label>
      {items.length === 0 && <p style={{ fontSize: 14 }}>Clover has no items yet. Add your products below.</p>}
      {items.map((i) => (
        <div key={i.id} className="flex flex-wrap items-center gap-[10px] py-[8px]">
          <span className="t-mono-xs flex-1 min-w-[180px]">{i.name}{i.price ? ` · ${money(i.price)}` : ""}</span>
          <select className="t-mono-xs outline-none w-full md:w-[280px]" style={{ ...field, height: 44, width: undefined }} aria-label={`What is ${i.name}`}
            value={links[i.id] ? `${links[i.id].product_id}|${links[i.id].size}` : ""}
            onChange={(e) => { const [product_id, size] = e.target.value.split("|"); setLinks({ ...links, [i.id]: e.target.value ? { product_id, size } : null }); }}>
            <option value="">NOT ON THE WEBSITE</option>
            {products.map((p) => (p.sizes || []).map((s) => <option key={`${p.id}|${s}`} value={`${p.id}|${s}`}>{s} · {p.name.toUpperCase()}</option>))}
          </select>
        </div>
      ))}
      {guessed && <p className="t-mono-xs mt-[8px]">WE GUESSED SOME FROM THEIR NAMES. CHECK THEM, THEN SAVE.</p>}
      {items.length > 0 && <button type="button" className="btn-primary mt-[12px]" style={{ height: 46, fontSize: 12 }} disabled={!!busy} onClick={save}>{busy === "save" ? "SAVING…" : "SAVE"}</button>}
      {missing.length > 0 && (
        <div className="mt-[18px] pt-[14px]" style={{ borderTop: "1px solid var(--muted-dark)" }}>
          {missing.map((p) => <button key={p.id} type="button" className="tap t-mono-xs block py-[8px] text-left" style={link} disabled={!!busy} onClick={() => add(p)}>{busy === p.id ? "ADDING…" : `+ ADD ${p.name.toUpperCase()} TO CLOVER, ONE ITEM PER SIZE`}</button>)}
        </div>
      )}
      {msg && <p className="t-mono-xs mt-[12px]" role="status" data-testid="clover-msg">{msg}</p>}
    </div>
  );
}

export default function Connections({ go }) {
  const [d, setD] = useState(null);
  const [open, setOpen] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get("/admin/connections").then(({ data }) => setD(data)).catch((e) => setMsg(errText(e, "Couldn't load this. Refresh the page."))); }, []);

  const run = async (call, done = "") => {
    setBusy(true);
    setMsg("");
    try { setD((await call()).data); setMsg(done); } catch (e) { setMsg(errText(e)); } finally { setBusy(false); }
  };

  if (!d) return <div><Title>CONNECTIONS</Title><p className="t-mono-xs" style={{ color: "var(--muted)" }}>{msg || "LOADING…"}</p></div>;
  const { clover, texts, email } = d;
  const btn = (label, fn) => <button type="button" className="tap t-mono-xs" style={link} disabled={busy} onClick={fn}>{label}</button>;

  return (
    <div className="max-w-[820px]" data-testid="studio-connections">
      <Title>CONNECTIONS</Title>
      {msg && <p className="t-mono-xs mb-[16px]" role="status">{msg}</p>}

      <Row name="CLOVER" on={clover.on && !clover.error} state={clover.on ? (clover.error ? "NEEDS A LOOK" : "CONNECTED") : "NOT CONNECTED"}
        action={!clover.on && open !== "clover" && btn("CONNECT", () => setOpen("clover"))}>
        {!clover.on && "In-person sales lower your website stock, and website sales lower Clover's. Needs a Clover plan with items and orders (Essentials or higher)."}
        {clover.on && (
          <>
            <p>{clover.name || "Your shop"} · {clover.linked} item{clover.linked === 1 ? "" : "s"} matched · {clover.synced_at ? `last checked ${when(clover.synced_at)}` : "first check is coming up"}. Your website stock is the main count, so change stock in Studio, not in Clover.</p>
            {clover.error && <p className="mt-[6px]" style={{ color: "#B00020" }}>{clover.error}</p>}
            {clover.needs_size > 0 && <p className="mt-[6px]">{btn(`${clover.needs_size} SALE${clover.needs_size === 1 ? "" : "S"} NEED${clover.needs_size === 1 ? "S" : ""} A SIZE`, () => go("inperson"))}</p>}
            <div className="flex flex-wrap gap-x-[20px] gap-y-[10px] mt-[12px]" style={{ color: "var(--ink)" }}>
              {btn(open === "items" ? "HIDE ITEMS" : "MATCH ITEMS", () => setOpen(open === "items" ? "" : "items"))}
              {btn(busy ? "CHECKING…" : "CHECK NOW", () => run(() => api.post("/admin/connections/clover/sync"), "Clover is up to date."))}
              {btn("DISCONNECT", () => window.confirm("Disconnect Clover? Its sales stop lowering your website stock.") && run(() => api.delete("/admin/connections/clover")).then(() => setOpen("")))}
            </div>
          </>
        )}
        {open === "clover" && (
          <KeyForm onCancel={() => setOpen("")} fields={[["merchant_id", "MERCHANT ID"], ["token", "API TOKEN", true]]}
            onSave={async (v) => { setD((await api.put("/admin/connections/clover", v)).data); setOpen("items"); }}
            help={["On a computer, sign in at clover.com to open your Merchant Dashboard.", "The merchant ID is in the web address, right after /m/.",
              "Go to Settings, then Business Operations, then API tokens. Tap Create new token.",
              "Allow Read for Merchant and Orders, and Read and Write for Inventory. Then copy the token here."]} />
        )}
        {open === "items" && clover.on && <CloverItems onSaved={setD} />}
      </Row>

      <Row name="TEXT MESSAGES" on={texts.on} state={texts.on ? "ON" : texts.saved ? "WAITING FOR TWILIO" : "NOT CONNECTED"}
        action={!texts.saved && !texts.on && open !== "texts" && btn("CONNECT", () => setOpen("texts"))}>
        <p>{texts.on ? `${texts.number} · ${texts.confirmed} confirmed.` : texts.saved ? TEXT_STATUS[texts.status] || "Waiting for Twilio to approve your number." : "Sent through Twilio."}{" "}
          {texts.phones} phone{texts.phones === 1 ? "" : "s"} collected. People only get drop texts after they reply Y.</p>
        {texts.error && <p className="mt-[6px]" style={{ color: "#B00020" }}>{texts.error}</p>}
        <div className="flex flex-wrap gap-x-[20px] gap-y-[10px] mt-[12px]" style={{ color: "var(--ink)" }}>
          {texts.on && texts.phones > texts.confirmed && btn("SEND CONFIRMATION TEXTS", () => go("subscribers"))}
          {texts.saved && !texts.on && btn(busy ? "CHECKING…" : "CHECK AGAIN", () => run(() => api.post("/admin/connections/texts/check")))}
          {texts.saved && btn("DISCONNECT", () => window.confirm("Disconnect texts? No more texts go out until you connect again.") && run(() => api.delete("/admin/connections/texts")))}
        </div>
        {open === "texts" && (
          <KeyForm onCancel={() => setOpen("")} fields={[["account_sid", "ACCOUNT SID"], ["auth_token", "AUTH TOKEN", true], ["number", "TWILIO PHONE NUMBER"]]}
            onSave={async (v) => { setD((await api.put("/admin/connections/texts", v)).data); setOpen(""); }}
            help={["Make a Twilio account at twilio.com and add a card, so it isn't a trial.", "Buy a toll-free number (it starts with 8). It's about $2 a month.",
              "Copy the Account SID and Auth Token from the Twilio home page.", "Paste them here. We point replies like Y and STOP to your shop for you."]} />
        )}
      </Row>

      <Row name="EMAIL" on={email.on} state={email.on ? "CONNECTED" : "NOT CONNECTED"}>
        Resend. {email.list} {email.list === 1 ? "person" : "people"} on the list.{email.left != null && ` About ${email.left} of today's 100 free emails left, and order receipts use them too.`}
        {email.left != null && email.list > 80 && <Notice>YOUR LIST IS CLOSE TO THE FREE LIMIT OF 100 EMAILS A DAY. UPGRADE RESEND BEFORE YOUR NEXT DROP.</Notice>}
      </Row>
      <Row name="STRIPE" on={d.stripe.on && !d.stripe.test} state={d.stripe.on ? (d.stripe.test ? "TEST MODE" : "CONNECTED") : "NOT CONNECTED"}>Website payments, Apple Pay and Google Pay.</Row>
      <Row name="USPS" on={false} state={d.usps.rates ? "RATES ON · LABELS WAITING" : "NOT CONNECTED"}>Live shipping prices at checkout. Printing labels here is waiting on USPS.</Row>
    </div>
  );
}
