import { useEffect, useState } from "react";
import { api } from "@/lib/store";
import { Title, Stat, Notice, Pill, money, when, day } from "./ui";

const n = (k) => `${k || 0} order${k === 1 ? "" : "s"}`;

function Countdown({ at }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  const ms = new Date(at).getTime() - now;
  if (!at || Number.isNaN(ms) || ms <= 0) return null;
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return <>{d > 0 ? `${d}D ` : ""}{h}H {m}M</>;
}

export default function Overview({ go }) {
  const [d, setD] = useState(null);
  useEffect(() => { api.get("/admin/overview").then(({ data }) => setD(data)).catch(() => setD({})); }, []);
  if (!d) return <p className="t-mono-xs" style={{ color: "var(--muted)" }}>LOADING…</p>;

  const drop = d.drop || {};
  const upcoming = drop.mode && drop.at && new Date(drop.at) > new Date();

  return (
    <div data-testid="studio-overview">
      <Title>OVERVIEW</Title>

      {drop.mode && (
        <button type="button" className="w-full text-left mb-[18px] p-[18px] flex flex-wrap items-center justify-between gap-[12px]"
          style={{ background: "var(--ink)", color: "white" }} onClick={() => go("dropmode")}>
          <span className="t-mono-sm">{drop.label} · {upcoming ? `OPENS ${drop.display || when(drop.at)}` : "STORE LOCKED (DROP MODE ON)"}</span>
          {upcoming && <span className="font-display" style={{ fontSize: 22 }}><Countdown at={drop.at} /></span>}
        </button>
      )}

      {d.to_ship > 0 && (
        <button type="button" className="w-full text-left mb-[18px] p-[16px] flex justify-between items-center"
          style={{ border: "1px solid var(--ink)" }} onClick={() => go("orders")} data-testid="overview-to-ship">
          <span className="t-mono-sm">{d.to_ship} ORDER{d.to_ship === 1 ? "" : "S"} WAITING TO SHIP</span>
          <span className="t-mono-xs">OPEN ORDERS →</span>
        </button>
      )}

      {d.to_approve > 0 && (
        <button type="button" className="w-full text-left mb-[18px] p-[16px] flex justify-between items-center gap-[12px]"
          style={{ border: "1px solid var(--ink)" }} onClick={() => go("automations")} data-testid="overview-to-approve">
          <span className="t-mono-sm">{d.to_approve} MESSAGE{d.to_approve === 1 ? "" : "S"} READY TO SEND</span>
          <span className="t-mono-xs">LOOK IT OVER →</span>
        </button>
      )}

      {d.in_person?.items > 0 && (
        <button type="button" className="w-full text-left mb-[10px] p-[16px] flex justify-between items-center gap-[12px]" style={{ background: "var(--studio)" }} onClick={() => go("inperson")}>
          <span className="t-mono-sm">IN PERSON, LAST 30 DAYS · {money(d.in_person.sales)}</span>
          <span className="t-mono-xs">{d.in_person.items} SOLD →</span>
        </button>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-[10px] mb-[10px]">
        <Stat label="SALES TODAY" value={money(d.today?.sales)} sub={n(d.today?.orders)} />
        <Stat label="LAST 7 DAYS" value={money(d.week?.sales)} sub={n(d.week?.orders)} />
        <Stat label="LAST 30 DAYS" value={money(d.month?.sales)} sub={n(d.month?.orders)} />
        <Stat label="ALL TIME" value={money(d.all?.sales)} sub={`avg order ${money(d.average_order)}`} />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-[10px] mb-[36px]">
        <Stat label="EMAIL LIST" value={d.list?.email ?? 0} sub={`+${d.list?.new_week || 0} this week`} />
        <Stat label="TEXT LIST" value={d.list?.sms ?? 0} sub={d.sms_ready ? `${d.list?.sms_confirmed || 0} confirmed` : "texts not connected yet"} />
        <button type="button" className="text-left flex flex-col [&>div]:flex-1 [&>div]:w-full" onClick={() => go("send")}><Stat label="LAST DROP EMAIL"
          value={d.last_campaign ? (d.last_campaign.results?.emails ?? d.last_campaign.audience_size?.emails ?? 0) : "—"}
          sub={d.last_campaign ? `${d.last_campaign.status} · ${day(d.last_campaign.sent_at || d.last_campaign.created_at)}` : "send your first →"} /></button>
        <button type="button" className="text-left flex flex-col [&>div]:flex-1 [&>div]:w-full" onClick={() => go("customers")}><Stat label="CUSTOMERS" value={d.all?.orders ? "VIEW" : "0"} sub="who bought, how much →" /></button>
      </div>

      {!d.email_ready && <Notice>EMAIL ISN'T CONNECTED ON THIS SERVER, SO RECEIPTS AND DROP EMAILS WON'T SEND.</Notice>}

      <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-[36px]">
        <div>
          <p className="t-mono-xs mb-[10px]" style={{ color: "var(--muted)" }}>LATEST ORDERS</p>
          {(d.recent_orders || []).length === 0 && <p className="t-body" style={{ color: "var(--muted)", fontSize: 14 }}>No orders yet. They'll show up here the moment someone buys.</p>}
          {(d.recent_orders || []).map((o) => (
            <button type="button" key={o.id} className="w-full text-left flex items-center gap-[8px] md:gap-[12px] py-[12px]" style={{ borderTop: "1px solid var(--hairline)" }}
              onClick={() => go("orders", { order: o.id })}>
              <span className="t-mono-sm w-[64px] md:w-[78px] shrink-0">{o.order_number}</span>
              <span className="t-mono-xs flex-1 min-w-0 truncate">{o.customer_name || o.customer_email}</span>
              {o.fulfillment_status === "shipped" ? <Pill>SHIPPED</Pill> : o.payment_status === "paid" ? <Pill dark>TO SHIP</Pill> : <Pill>{o.payment_status.replace("_", " ").toUpperCase()}</Pill>}
              <span className="t-mono-sm w-[64px] md:w-[78px] text-right shrink-0">{money(o.amount)}</span>
            </button>
          ))}
        </div>
        <div>
          <p className="t-mono-xs mb-[10px]" style={{ color: "var(--muted)" }}>BEST SELLERS</p>
          {(d.top_products || []).length === 0 && <p className="t-body" style={{ color: "var(--muted)", fontSize: 14 }}>Nothing sold yet.</p>}
          {(d.top_products || []).map((p) => (
            <div key={p.name} className="flex justify-between py-[12px]" style={{ borderTop: "1px solid var(--hairline)" }}>
              <span className="t-mono-xs">{p.name}</span><span className="t-mono-xs">{p.units} SOLD</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
