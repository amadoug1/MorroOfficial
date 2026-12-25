import { useEffect, useState } from "react";
import { api } from "@/lib/store";
import { Title, Stat, Pill, Empty, field, money, day } from "./ui";

function downloadCsv(rows) {
  const head = ["name", "email", "phone", "orders", "spent", "first_order", "last_order", "location", "email_list", "texts"];
  const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const body = rows.map((c) => [c.name, c.email, c.phone, c.orders, c.spent, (c.first || "").slice(0, 10), (c.last || "").slice(0, 10),
    c.place, c.email_list ? "yes" : "no", c.texts ? "yes" : "no"].map(cell).join(","));
  const url = URL.createObjectURL(new Blob([[head.join(","), ...body].join("\n")], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url; a.download = `morro-customers-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  URL.revokeObjectURL(url);
}

export default function Customers({ go }) {
  const [q, setQ] = useState("");
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null);
  const [orders, setOrders] = useState([]);

  useEffect(() => {
    const t = setTimeout(() => api.get("/admin/customers", { params: { q } }).then(({ data: d }) => setData(d)).catch(() => setData({ items: [] })), 200);
    return () => clearTimeout(t);
  }, [q]);

  const toggle = async (c) => {
    if (open === c.email) { setOpen(null); return; }
    setOpen(c.email);
    setOrders([]);
    const { data: d } = await api.get("/admin/customers/orders", { params: { email: c.email } });
    setOrders(d);
  };

  return (
    <div data-testid="studio-customers">
      <Title action={data?.items?.length ? <button type="button" className="tap t-mono-xs shrink-0" style={{ textDecoration: "underline" }} onClick={() => downloadCsv(data.items)}>EXPORT CSV</button> : null}>
        CUSTOMERS
      </Title>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-[10px] mb-[24px] [&>*:last-child]:col-span-2 md:[&>*:last-child]:col-span-1">
        <Stat label="CUSTOMERS" value={data?.total ?? "—"} />
        <Stat label="CAME BACK FOR MORE" value={data?.repeat ?? "—"} sub="2+ orders" />
        <Stat label="TOTAL SPENT" value={data ? money(data.spent) : "—"} />
      </div>
      <input className="t-mono-sm outline-none mb-[16px]" style={field} placeholder="SEARCH NAME, EMAIL OR PHONE" value={q} onChange={(e) => setQ(e.target.value)} />

      {data && data.items.length === 0 && <Empty title={q ? "NO MATCHES" : "NO CUSTOMERS YET"}>{q ? "" : "Everyone who buys shows up here with their orders and how much they've spent."}</Empty>}
      {data?.items.map((c) => (
        <div key={c.email} style={{ borderTop: "1px solid var(--hairline)" }}>
          <button type="button" className="w-full text-left py-[13px] grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[1.4fr_80px_100px_110px_auto] items-center gap-[12px]" onClick={() => toggle(c)}>
            <span className="min-w-0">
              <span className="t-mono-sm block truncate">{c.name || c.email}</span>
              <span className="t-mono-xs block truncate" style={{ color: "var(--muted)" }}>{c.email}{c.place ? ` · ${c.place}` : ""}</span>
            </span>
            <span className="t-mono-xs hidden md:block">{c.orders} ORDER{c.orders === 1 ? "" : "S"}</span>
            <span className="t-mono-sm hidden md:block">{money(c.spent)}</span>
            <span className="t-mono-xs hidden md:block" style={{ color: "var(--muted)" }}>{day(c.last)}</span>
            <span className="flex flex-wrap items-center gap-[6px] justify-end">
              <span className="md:hidden t-mono-xs">{money(c.spent)}</span>
              {c.orders > 1 && <Pill dark>REPEAT</Pill>}
              {c.email_list && <Pill>ON LIST</Pill>}
            </span>
          </button>
          {open === c.email && (
            <div className="pb-[16px] pl-[14px]" style={{ borderLeft: "2px solid var(--ink)" }}>
              <p className="t-mono-xs mb-[8px]" style={{ color: "var(--muted)" }}>
                {[c.phone, `FIRST ORDER ${day(c.first)}`, c.email_list ? "GETS DROP EMAILS" : "NOT ON THE EMAIL LIST", c.texts ? "GETS TEXTS" : ""].filter(Boolean).join(" · ")}
              </p>
              {orders.map((o) => (
                <button type="button" key={o.id} className="flex gap-[14px] py-[13px] md:py-[6px] t-mono-xs" onClick={() => go("orders", { order: o.id })}>
                  <span style={{ textDecoration: "underline" }}>{o.order_number}</span><span>{day(o.paid_at)}</span><span>{money(o.amount)}</span>
                  <span style={{ color: "var(--muted)" }}>{o.fulfillment_status === "shipped" ? "SHIPPED" : "TO SHIP"}</span>
                </button>
              ))}
              <a href={`mailto:${c.email}`} className="tap t-mono-xs mt-[6px] inline-block" style={{ textDecoration: "underline" }}>EMAIL {(c.name || "").split(" ")[0].toUpperCase() || "THEM"}</a>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
