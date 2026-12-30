import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, useStore, ADMIN_TOKEN_KEY } from "@/lib/store";
import { usePageTitle } from "@/lib/usePageTitle";
import Overview from "./Overview";
import Orders from "./Orders";
import Products from "./Products";
import Sale from "./Sale";
import Customers from "./Customers";
import InnerCircle from "./InnerCircle";
import Send from "./Send";
import Content from "./Content";
import DropMode from "./DropMode";
import Account from "./Account";
import Automations from "./Automations";
import InPerson from "./InPerson";
import Connections from "./Connections";

const SECTIONS = [
  ["overview", "OVERVIEW"],
  ["orders", "ORDERS"],
  ["inperson", "SELL IN PERSON"],
  ["products", "PRODUCTS"],
  ["sale", "SALE"],
  ["customers", "CUSTOMERS"],
  ["subscribers", "INNER CIRCLE"],
  ["send", "SEND A DROP"],
  ["automations", "AUTOMATIONS"],
  ["content", "SITE CONTENT"],
  ["dropmode", "DROP MODE"],
  ["connections", "CONNECTIONS"],
  ["account", "ACCOUNT"],
];
const KEYS = SECTIONS.map(([k]) => k);

function readTab() {
  const t = new URLSearchParams(window.location.search).get("tab");
  return KEYS.includes(t) ? t : "overview";
}

export default function Studio() {
  usePageTitle("Studio");
  const navigate = useNavigate();
  const { refreshSettings } = useStore();
  const [auth, setAuth] = useState(null);
  const [settings, setSettings] = useState(null);
  const [tab, setTabState] = useState(readTab);
  const [toShip, setToShip] = useState(0);
  // Lets one screen open another with something prefilled (e.g. "email the restock list").
  const [handoff, setHandoff] = useState(null);

  const [visit, setVisit] = useState(0); // tapping a tab always starts that screen fresh

  const setTab = useCallback((t, data = null) => {
    setVisit((n) => n + 1);
    setHandoff(data);
    setTabState(t);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", t);
    url.searchParams.delete("order");
    window.history.replaceState(null, "", url);
    window.scrollTo(0, 0);
  }, []);

  const loadSettings = useCallback(() => api.get("/admin/settings").then(({ data }) => setSettings(data)), []);
  const loadBadge = useCallback(() => api.get("/admin/orders", { params: { status: "to_ship" } })
    .then(({ data }) => setToShip(data.counts?.to_ship || 0)).catch(() => {}), []);

  useEffect(() => {
    api.get("/auth/me")
      .then(({ data }) => { setAuth(data); loadSettings(); loadBadge(); })
      .catch(() => navigate("/account"));
  }, [navigate, loadSettings, loadBadge]);

  useEffect(() => {
    const onPop = () => setTabState(readTab());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Phones: the tabs scroll sideways, so bring the open one into view.
  const tabs = useRef(null);
  const ready = !!auth && !!settings;
  useEffect(() => {
    const strip = tabs.current;
    const on = strip?.querySelector('[aria-current="page"]');
    if (on) strip.scrollTo({ left: on.offsetLeft - strip.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2, behavior: "smooth" });
  }, [tab, ready]);

  const logout = async () => {
    await api.post("/auth/logout").catch(() => {});
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    await refreshSettings();
    navigate("/account");
  };

  if (!auth || !settings) return <div style={{ paddingTop: 120 }} data-testid="admin-loading" />;

  const onSettings = (s) => { setSettings(s); refreshSettings(); };
  const props = { settings, onSettings, go: setTab, handoff, refreshBadge: loadBadge };

  return (
    <div className="md:flex" data-testid="admin-page" style={{ minHeight: "80vh" }}>
      <nav aria-label="Studio" className="md:w-[210px] md:shrink-0 md:sticky md:top-[70px] md:self-start md:h-[calc(100vh-70px)] md:overflow-y-auto"
        style={{ borderRight: "1px solid var(--hairline)" }}>
        <div className="px-[20px] md:px-[24px] pt-[22px] md:pt-[34px] pb-[10px] flex md:block items-baseline justify-between gap-[14px]">
          <p className="t-mono-sm shrink-0" style={{ letterSpacing: ".22em", fontWeight: 500 }}>MORRO OFFICIAL</p>
          <p className="t-mono-xs md:mt-[4px] min-w-0 truncate" style={{ color: "var(--muted)" }}>{auth.email}</p>
        </div>
        <div ref={tabs} className="studio-tabs flex md:flex-col gap-x-[18px] overflow-x-auto px-[20px] md:px-[24px] pb-[4px] md:pb-[24px] md:pt-[14px] border-b md:border-b-0"
          style={{ scrollbarWidth: "none", borderColor: "var(--hairline)" }}>
          {SECTIONS.map(([k, label]) => (
            <button key={k} type="button" data-testid={`admin-tab-${k}`} onClick={() => setTab(k)}
              aria-current={tab === k ? "page" : undefined}
              className="t-mono-sm text-left whitespace-nowrap shrink-0 py-[14px] md:py-[9px] flex items-center gap-[8px]"
              style={{
                color: tab === k ? "var(--ink)" : "var(--muted)",
                borderLeft: "2px solid", borderLeftColor: tab === k ? "var(--ink)" : "transparent",
                paddingLeft: 10, marginLeft: -12,
              }}>
              {label}
              {k === "orders" && toShip > 0 && <span className="t-mono-xs px-[5px]" style={{ background: "var(--ink)", color: "white" }}>{toShip}</span>}
            </button>
          ))}
          <div className="hidden md:block my-[14px]" style={{ borderTop: "1px solid var(--hairline)" }} />
          <a href="/" target="_blank" rel="noreferrer" className="t-mono-sm whitespace-nowrap shrink-0 py-[14px] md:py-[9px]" style={{ color: "var(--muted)" }}>VIEW SITE ↗</a>
          <button type="button" data-testid="admin-logout" className="t-mono-sm text-left whitespace-nowrap shrink-0 py-[14px] md:py-[9px]" style={{ color: "var(--muted)" }} onClick={logout}>SIGN OUT</button>
        </div>
      </nav>

      <main className="flex-1 min-w-0 px-[20px] md:px-[44px] pt-[28px] md:pt-[34px] pb-[100px]">
        {tab === "overview" && <Overview {...props} />}
        {tab === "orders" && <Orders key={visit} {...props} />}
        {tab === "products" && <Products key={visit} {...props} />}
        {tab === "sale" && <Sale {...props} />}
        {tab === "customers" && <Customers {...props} />}
        {tab === "subscribers" && <InnerCircle {...props} />}
        {tab === "send" && <Send {...props} />}
        {tab === "content" && <Content {...props} />}
        {tab === "dropmode" && <DropMode {...props} />}
        {tab === "inperson" && <InPerson {...props} />}
        {tab === "automations" && <Automations {...props} />}
        {tab === "connections" && <Connections {...props} />}
        {tab === "account" && <Account {...props} auth={auth} />}
      </main>
    </div>
  );
}
