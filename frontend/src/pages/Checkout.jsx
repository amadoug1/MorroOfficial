import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { loadStripe } from "@stripe/stripe-js";
import { api, useStore } from "../lib/store";
import { usePageTitle } from "@/lib/usePageTitle";
import { thumb } from "@/lib/img";
import { Star } from "../components/Star";

const APPEARANCE = {
  theme: "flat",
  variables: {
    fontFamily: "'IBM Plex Mono', monospace",
    fontSizeBase: "14px",
    colorPrimary: "#111111",
    colorText: "#111111",
    colorTextSecondary: "#555555",
    colorBackground: "#FFFFFF",
    colorDanger: "#B42318",
    borderRadius: "0px",
    spacingUnit: "4px",
  },
  rules: {
    ".Input": { border: "1px solid #111111", boxShadow: "none", padding: "12px" },
    ".Input:focus": { border: "1px solid #111111", boxShadow: "0 0 0 1px #111111" },
    ".Label": { fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.08em", color: "#555555" },
    ".Tab": { border: "1px solid #111111", boxShadow: "none" },
    ".Tab--selected": { backgroundColor: "#111111", color: "#FFFFFF" },
    ".TabIcon--selected": { fill: "#FFFFFF" },
    ".TabLabel--selected": { color: "#FFFFFF" },
    ".AccordionItem": { border: "1px solid #111111", boxShadow: "none" },
    ".CheckboxInput": { border: "1px solid #111111", backgroundColor: "#FFFFFF" },
    ".CheckboxInput--checked": { backgroundColor: "#111111" },
  },
};
const FONTS = [{ cssSrc: "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&display=swap" }];

const money = (minor) => `$${(minor / 100).toFixed(2)}`;
const addrKey = (v) => JSON.stringify([v?.name, v?.address]);

function days(est) {
  const lo = est?.minimum?.value;
  const hi = est?.maximum?.value;
  if (!lo || !hi) return "";
  return lo === hi ? `${lo} BUSINESS DAY${lo > 1 ? "S" : ""}` : `${lo}–${hi} BUSINESS DAYS`;
}

function Section({ n, title, children, testid }) {
  return (
    <section className="mb-[36px]" data-testid={testid}>
      <p className="t-mono-sm mb-[14px]" style={{ borderBottom: "1px solid var(--ink)", paddingBottom: 8 }}>
        {n} — {title}
      </p>
      {children}
    </section>
  );
}

export default function Checkout() {
  usePageTitle("Checkout");
  const { cart, subtotal, saleKey } = useStore();
  const [phase, setPhase] = useState("loading"); // loading | ready | error | empty
  const [error, setError] = useState("");
  const [session, setSession] = useState(null);
  const [lines, setLines] = useState(null); // what the server is charging for each item
  const [cheaper, setCheaper] = useState(false); // a sale started after this checkout was opened
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [shipState, setShipState] = useState("idle"); // idle | pricing | priced | error
  const [shipError, setShipError] = useState("");
  const [optIn, setOptIn] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState("");
  const [shipTo, setShipTo] = useState(null);
  const [addressHidden, setAddressHidden] = useState(false);
  const actionsRef = useRef(null);
  const addressRef = useRef(null);
  const stripeRef = useRef(null);
  const walletRef = useRef(null);
  const optInRef = useRef(false);
  const [walletShown, setWalletShown] = useState(false);
  const sessionIdRef = useRef("");
  const lastAddr = useRef("");
  const timer = useRef(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!cart.length) {
      setPhase("empty");
      return;
    }
    let addressEl;
    let paymentEl;
    (async () => {
      try {
        const { data } = await api.post("/checkout", {
          items: cart, origin_url: window.location.origin, ui: "elements",
        });
        if (!data.client_secret) {
          window.location.href = data.checkout_url; // on-site checkout is switched off
          return;
        }
        sessionIdRef.current = data.session_id;
        if (data.items) setLines(data.items);
        const stripe = await loadStripe(data.publishable_key);
        stripeRef.current = stripe;
        const checkout = stripe.initCheckoutElementsSdk({
          clientSecret: data.client_secret,
          elementsOptions: { appearance: APPEARANCE, fonts: FONTS },
        });
        checkout.on("change", (s) => setSession(s));
        const loaded = await checkout.loadActions();
        if (loaded.type === "error") throw new Error(loaded.error.message);
        actionsRef.current = loaded.actions;
        setSession(loaded.actions.getSession());

        addressEl = checkout.createShippingAddressElement({ fields: { phone: "always" } });
        addressEl.mount("#morro-ship-address");
        addressRef.current = addressEl;
        addressEl.on("change", (e) => {
          clearTimeout(timer.current);
          if (!e.complete) return;
          timer.current = setTimeout(() => priceShipping(e.value), 500);
        });
        paymentEl = checkout.createPaymentElement({
          layout: "accordion",
          fields: { billingDetails: { name: "never", email: "never", address: "never" } },
        });
        paymentEl.mount("#morro-payment");
        setPhase("ready");
      } catch (e) {
        setError(e.response?.data?.detail || e.message || "Checkout is unavailable right now.");
        setPhase("error");
      }
    })();
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!lines || !saleKey) return;
    api.get("/products").then(({ data }) => {
      const now = Object.fromEntries(data.map((p) => [p.id, p.price]));
      setCheaper(lines.some((l) => now[l.product_id] < l.price));
    }).catch(() => {});
  }, [lines, saleKey]);

  const priceShipping = async (value) => {
    const key = addrKey(value);
    if (key === lastAddr.current) return;
    lastAddr.current = key;
    const actions = actionsRef.current;
    setShipState("pricing");
    setShipError("");
    if (value.phone) actions.updatePhoneNumber(value.phone);
    const result = await actions.runServerUpdate(async () => {
      const { data } = await api.post("/checkout/shipping", {
        checkout_session_id: sessionIdRef.current,
        shipping_details: { name: value.name, address: value.address },
        phone: value.phone || null,
      });
      if (data.type === "error") throw new Error(data.message);
      return data;
    }).catch((e) => ({ type: "error", error: e }));
    if (result.type === "error") {
      lastAddr.current = "";
      setShipError(result.error?.message || "We couldn't price shipping for that address.");
      setShipState("error");
      return;
    }
    setSession(result.session);
    setShipTo(value);
    setShipState("priced");
  };

  const saveEmail = async () => {
    if (!email.trim()) return;
    const r = await actionsRef.current?.updateEmail(email.trim());
    setEmailError(r?.type === "error" ? "Enter a valid email address." : "");
  };

  const pay = async () => {
    const actions = actionsRef.current;
    if (!actions) return;
    setPayError("");
    if (!email.trim()) {
      setEmailError("Enter your email for the receipt and tracking.");
      document.getElementById("morro-email")?.focus();
      return;
    }
    if (shipState !== "priced") {
      setPayError(shipState === "pricing" ? "Getting shipping prices…" : "Enter your full shipping address first.");
      return;
    }
    setPaying(true);
    try {
      await api.post("/checkout/opt-in", { checkout_session_id: sessionIdRef.current, opt_in: optIn });
    } catch { /* never blocks paying */ }
    // Stripe takes the address we priced; its form has to be closed while paying.
    addressRef.current?.unmount();
    setAddressHidden(true);
    let r;
    try {
      r = await actions.confirm({
        email: email.trim(),
        // The card form's "billing same as shipping" box reads the address form, which is closed now.
        billingAddress: { name: shipTo.name, address: shipTo.address },
      });
    } catch (e) {
      r = { type: "error", error: e };
    }
    if (r.type === "error") {
      addressRef.current?.mount("#morro-ship-address");
      setAddressHidden(false);
      setPayError(r.error?.message || "Payment didn't go through. Try again.");
      setPaying(false);
    }
  };

  const chosenName = session?.shipping?.shippingOption?.displayName || "";
  useEffect(() => { optInRef.current = optIn; }, [optIn]);

  // Apple Pay / Google Pay: a wallet-only session for the address and USPS price already on the page.
  useEffect(() => {
    if (shipState !== "priced" || !chosenName || !stripeRef.current) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const { data } = await api.post("/checkout/express", {
          checkout_session_id: sessionIdRef.current, shipping_option: chosenName, email: email.trim() || null,
        });
        if (cancelled) return;
        const wallet = stripeRef.current.initCheckoutElementsSdk({
          clientSecret: data.client_secret, elementsOptions: { appearance: APPEARANCE },
        });
        const loaded = await wallet.loadActions();
        if (cancelled || loaded.type === "error") return;
        walletRef.current?.destroy();
        const el = wallet.createExpressCheckoutElement({
          buttonHeight: 48,
          buttonTheme: { applePay: "black", googlePay: "black" },
          buttonType: { applePay: "buy", googlePay: "buy" },
          paymentMethods: { applePay: "auto", googlePay: "auto", link: "never", amazonPay: "never", paypal: "never", klarna: "never" },
        });
        walletRef.current = el;
        el.on("ready", (e) => {
          const m = e.availablePaymentMethods;
          setWalletShown(!!(m && (m.applePay || m.googlePay)));
        });
        el.on("confirm", async (e) => {
          setPayError("");
          try {
            await api.post("/checkout/opt-in", { checkout_session_id: sessionIdRef.current, opt_in: optInRef.current });
          } catch { /* never blocks paying */ }
          const r = await loaded.actions.confirm({ expressCheckoutConfirmEvent: e });
          if (r.type === "error") {
            e.paymentFailed?.({ reason: "fail" });
            setPayError(r.error?.message || "Payment didn't go through. Try again.");
          }
        });
        el.mount("#morro-express");
      } catch {
        setWalletShown(false); // card checkout still works
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shipState, chosenName]);

  const options = session?.shippingOptions || [];
  const chosen = session?.shipping?.shippingOption?.id;
  const total = session?.total;
  const saved = (lines || cart).reduce((sum, i) => sum + (i.compare_at ? i.compare_at - i.price : 0) * i.qty, 0);

  if (phase === "empty") {
    return (
      <div className="px-[20px] text-center" style={{ paddingTop: 160, paddingBottom: 160 }} data-testid="checkout-empty">
        <p className="t-mono-sm mb-[24px]">YOUR BAG IS EMPTY</p>
        <Link to="/shop" className="btn-primary">SHOP</Link>
      </div>
    );
  }

  return (
    <div className="px-[20px] md:px-[40px]" style={{ paddingTop: 120, paddingBottom: 120 }} data-testid="checkout-page">
      <div className="max-w-[1100px] mx-auto grid md:grid-cols-[minmax(0,1fr)_380px] gap-[48px]">
        <div>
          <h1 className="font-display mb-[32px]" style={{ fontSize: "clamp(28px,4vw,44px)" }}>CHECKOUT</h1>
          {cheaper && !paying && (
            <div role="status" data-testid="checkout-cheaper" className="flex flex-wrap items-center justify-between mb-[32px]" style={{ background: "var(--black)", color: "#fff", padding: "16px 18px", gap: 14 }}>
              <span className="t-mono-xs">THE SALE JUST STARTED. YOUR PRICE IS LOWER NOW.</span>
              <button type="button" className="t-mono-xs" style={{ background: "#fff", color: "#111", padding: "10px 14px" }} onClick={() => window.location.reload()}>GET THE SALE PRICE</button>
            </div>
          )}
          {phase === "error" && (
            <div className="mb-[24px]" data-testid="checkout-error">
              <p className="t-mono-sm mb-[16px]">{error}</p>
              <Link to="/shop" className="t-mono-xs underline">BACK TO SHOP</Link>
            </div>
          )}
          {phase === "loading" && <p className="t-mono-xs mb-[24px]" style={{ color: "var(--muted)" }}>LOADING SECURE CHECKOUT…</p>}

          <div style={{ display: phase === "error" ? "none" : "block" }}>
            <Section n="01" title="CONTACT" testid="checkout-contact">
              <label htmlFor="morro-email" className="t-mono-xs block mb-[6px]" style={{ color: "var(--muted)" }}>EMAIL</label>
              <input
                id="morro-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setEmailError(""); }}
                onBlur={saveEmail}
                placeholder="you@example.com"
                className="w-full t-mono-sm"
                style={{ border: "1px solid var(--ink)", padding: "12px", outline: "none" }}
                data-testid="checkout-email"
              />
              {emailError && <p className="t-mono-xs mt-[6px]" style={{ color: "#B42318" }}>{emailError}</p>}
              <label className="flex items-start gap-[10px] mt-[14px] cursor-pointer t-mono-xs" data-testid="checkout-optin">
                <input type="checkbox" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} className="mt-[2px]" />
                <span>EMAIL ME ABOUT RESTOCKS AND NEW RELEASES</span>
              </label>
            </Section>

            <Section n="02" title="SHIPPING ADDRESS" testid="checkout-address">
              {addressHidden && shipTo && (
                <p className="t-mono-xs" data-testid="checkout-ship-to">
                  {shipTo.name}<br />{shipTo.address.line1}{shipTo.address.line2 ? `, ${shipTo.address.line2}` : ""}<br />
                  {shipTo.address.city}, {shipTo.address.state} {shipTo.address.postal_code}
                </p>
              )}
              <div id="morro-ship-address" />
            </Section>

            <Section n="03" title="SHIPPING METHOD" testid="checkout-shipping">
              {shipState === "idle" && (
                <p className="t-mono-xs" style={{ color: "var(--muted)" }}>ENTER YOUR ADDRESS AND PHONE TO SEE USPS PRICES.</p>
              )}
              {shipState === "pricing" && <p className="t-mono-xs" style={{ color: "var(--muted)" }}>GETTING USPS PRICES…</p>}
              {shipState === "error" && <p className="t-mono-xs" style={{ color: "#B42318" }} data-testid="checkout-ship-error">{shipError}</p>}
              {shipState === "priced" && (
                <div className="flex flex-col gap-[8px]">
                  {options.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => actionsRef.current.updateShippingOption(o.id)}
                      className="flex justify-between items-center text-left px-[14px] py-[12px]"
                      style={{ border: chosen === o.id ? "2px solid var(--ink)" : "1px solid var(--hairline)", background: "#fff" }}
                      data-testid="checkout-ship-option"
                    >
                      <span>
                        <span className="t-mono-sm block">{(o.displayName || "").toUpperCase()}</span>
                        <span className="t-mono-xs" style={{ color: "var(--muted)" }}>{days(o.deliveryEstimate)}</span>
                      </span>
                      <span className="t-mono-sm">{money(o.minorUnitsAmount)}</span>
                    </button>
                  ))}
                  <p className="t-mono-xs mt-[4px]" style={{ color: "var(--muted)" }}>
                    EXACT USPS POSTAGE TO YOUR ADDRESS. ORDERS SHIP WITHIN 2–4 BUSINESS DAYS.
                  </p>
                </div>
              )}
            </Section>

            <Section n="04" title="PAYMENT" testid="checkout-payment">
              <div style={{ display: walletShown && shipState === "priced" ? "block" : "none" }} data-testid="checkout-wallets">
                <div id="morro-express" />
                <p className="t-mono-xs text-center my-[14px]" style={{ color: "var(--muted)" }}>OR PAY BY CARD</p>
              </div>
              <div id="morro-payment" />
            </Section>

            <p className="t-mono-xs mb-[16px]" data-testid="checkout-no-returns">
              ALL SALES FINAL. MORRO OFFICIAL DOES NOT ACCEPT RETURNS OR OFFER REFUNDS. CHECK YOUR SIZE BEFORE YOU PAY.
            </p>
            {payError && <p className="t-mono-xs mb-[12px]" style={{ color: "#B42318" }} data-testid="checkout-pay-error">{payError}</p>}
            <button
              className="btn-primary w-full"
              onClick={pay}
              disabled={paying || phase !== "ready"}
              data-testid="checkout-pay"
            >
              <span className="btn-star"><Star size={16} /></span>
              {paying ? "PROCESSING…" : total && shipState === "priced" ? `PAY ${money(total.total.minorUnitsAmount)}` : "PAY"}
            </button>
            <p className="t-mono-xs mt-[10px] text-center" style={{ color: "var(--muted)" }}>SECURE PAYMENT BY STRIPE</p>
          </div>
        </div>

        <aside className="md:sticky md:top-[110px] self-start" style={{ border: "1px solid var(--ink)", padding: 20 }} data-testid="checkout-summary">
          <p className="t-mono-sm mb-[16px]">ORDER SUMMARY</p>
          {(lines || cart).map((i) => (
            <div key={`${i.name}-${i.size}-${i.color}`} className="flex gap-[12px] mb-[14px]">
              <img src={thumb(i.image)} alt="" style={{ width: 64, height: 80, objectFit: "cover", background: "var(--flatlay)" }} />
              <div className="flex-1">
                <p className="t-mono-xs">{i.name.toUpperCase()}</p>
                <p className="t-mono-xs" style={{ color: "var(--muted)" }}>{i.color} / {i.size} · QTY {i.qty}</p>
              </div>
              <p className="t-mono-xs text-right">
                {i.compare_at && <s className="block" style={{ color: "var(--muted)" }}><span className="sr-only">Regular price </span>${(i.compare_at * i.qty).toFixed(2)}</s>}
                ${(i.price * i.qty).toFixed(2)}
              </p>
            </div>
          ))}
          <div style={{ borderTop: "1px solid var(--hairline)", paddingTop: 12 }} className="flex flex-col gap-[6px]">
            <div className="flex justify-between t-mono-xs"><span>SUBTOTAL</span><span>{total ? money(total.subtotal.minorUnitsAmount) : `$${subtotal.toFixed(2)}`}</span></div>
            <div className="flex justify-between t-mono-xs">
              <span>SHIPPING</span>
              <span data-testid="checkout-summary-shipping">{shipState === "priced" && total ? money(total.shippingRate.minorUnitsAmount) : "ADD ADDRESS"}</span>
            </div>
            {saved > 0 && <div className="flex justify-between t-mono-xs" data-testid="checkout-savings"><span>YOU SAVE</span><span>${saved.toFixed(2)}</span></div>}
            <div className="flex justify-between t-mono-sm mt-[6px]" style={{ borderTop: "1px solid var(--ink)", paddingTop: 10 }}>
              <span>TOTAL</span>
              <span data-testid="checkout-summary-total">{total ? money(total.total.minorUnitsAmount) : `$${subtotal.toFixed(2)}`} USD</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
