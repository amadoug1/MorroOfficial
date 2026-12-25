import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { useStore } from "../lib/store";
import { srcSet } from "@/lib/img";
import { Star, fitSize, EASE, useReducedMotion } from "./Star";

const NY = { timeZone: "America/New_York" };

/** $65, or $64.50 when there are cents. */
export const shortPrice = (v) => `$${Number(v) % 1 ? Number(v).toFixed(2) : Number(v).toFixed(0)}`;

/** "ENDS TODAY 11:59 PM ET", "ENDS SUNDAY 11:59 PM ET" or "ENDS JAN 14". */
export function endsLabel(sale) {
  const end = new Date(sale.ends_at);
  const now = new Date(Date.now() + (sale.offset || 0));
  const ymd = (d) => d.toLocaleDateString("en-CA", NY);
  if (end - now > 6 * 86400000) return `ENDS ${end.toLocaleDateString("en-US", { ...NY, month: "short", day: "numeric" }).toUpperCase()}`;
  const day = ymd(end) === ymd(now) ? "TODAY" : end.toLocaleDateString("en-US", { ...NY, weekday: "long" }).toUpperCase();
  return `ENDS ${day} ${end.toLocaleTimeString("en-US", { ...NY, hour: "numeric", minute: "2-digit" })} ET`;
}

/** "DEC 25 — 27" */
function dateRange(sale) {
  const part = (iso, o) => new Date(iso).toLocaleDateString("en-US", { ...NY, ...o }).toUpperCase();
  const [m1, d1] = [part(sale.starts_at, { month: "short" }), part(sale.starts_at, { day: "numeric" })];
  const [m2, d2] = [part(sale.ends_at, { month: "short" }), part(sale.ends_at, { day: "numeric" })];
  if (m1 === m2 && d1 === d2) return `${m1} ${d1} ONLY`;
  return m1 === m2 ? `${m1} ${d1} — ${d2}` : `${m1} ${d1} — ${m2} ${d2}`;
}

const pad = (n) => String(n).padStart(2, "0");

/** Time left, by the server's clock so a wrong phone clock can't show the wrong time. */
export function useTimeLeft(sale) {
  const end = sale ? Date.parse(sale.ends_at) : 0;
  const offset = sale?.offset || 0;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!end) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [end]);
  const s = Math.max(0, Math.floor((end - now - offset) / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

function Digits({ value, size, reduced }) {
  return (
    <span className="font-display flex" style={{ fontSize: size, lineHeight: 1, height: size, overflow: "hidden", fontVariantNumeric: "tabular-nums" }}>
      {value.split("").map((c, i) => (
        <span key={i} className="relative inline-block" style={{ minWidth: "0.78em", textAlign: "center" }}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={c} className="inline-block"
              initial={reduced ? false : { y: "-100%" }} animate={{ y: "0%" }} exit={reduced ? { opacity: 0 } : { y: "100%" }}
              transition={{ duration: reduced ? 0 : 0.35, ease: EASE }}>{c}</motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  );
}

export function SaleClock({ sale, size = 40, testid = "sale-clock" }) {
  const reduced = useReducedMotion();
  const t = useTimeLeft(sale);
  const parts = [["DAYS", String(t.d)], ["HOURS", pad(t.h)], ["MIN", pad(t.m)], ["SEC", pad(t.s)]].slice(t.d ? 0 : 1);
  return (
    <div className="flex" data-testid={testid}>
      <span className="sr-only">{endsLabel(sale)}</span>
      {parts.map(([label, v], i) => (
        <div key={label} aria-hidden style={{ padding: i ? `0 ${size * 0.38}px` : `0 ${size * 0.38}px 0 0`, borderLeft: i ? "1px solid #444" : "none" }}>
          <Digits value={v} size={size} reduced={reduced} />
          <span className="t-mono-xs block mt-[6px]" style={{ color: "var(--muted-dark)" }}>{label}</span>
        </div>
      ))}
    </div>
  );
}

/** Price with the regular price crossed out while the product is on sale. */
export function Price({ product, className = "t-mono-price", suffix = "", testid }) {
  return (
    <p className={className} data-testid={testid} style={{ whiteSpace: "nowrap" }}>
      {product.compare_at && (
        <s style={{ color: "var(--muted)", fontWeight: 400, marginRight: 8 }}>
          <span className="sr-only">Regular price </span>${product.compare_at.toFixed(2)}
        </s>
      )}
      {product.compare_at && <span className="sr-only">Sale price </span>}
      ${product.price.toFixed(2)}{suffix}
    </p>
  );
}

function headline(sale) {
  return sale.same_price ? shortPrice(sale.product.price) : `UP TO ${sale.max_percent}% OFF`;
}

/** Black bar at the very top of every page. */
export function SaleBar({ sale }) {
  const t = useTimeLeft(sale);
  return (
    <Link to={sale.count === 1 ? `/product/${sale.product.slug}` : "/shop"} data-testid="sale-bar"
      className="t-mono-sm flex items-center justify-center text-white no-underline"
      style={{ background: "var(--black)", height: 36, gap: 10, padding: "0 12px", whiteSpace: "nowrap" }}>
      <Star size={12} spinning spinDuration={6} />
      <span className="overflow-hidden text-ellipsis min-w-0">{sale.name.toUpperCase()}</span>
      <span>{headline(sale)}</span>
      {sale.same_price && <s className="hidden sm:inline" style={{ color: "var(--muted-dark)" }}>{shortPrice(sale.product.compare_at)}</s>}
      {sale.countdown
        ? <span aria-hidden style={{ fontVariantNumeric: "tabular-nums" }}>{t.d ? `${t.d}D ` : ""}{pad(t.h)}:{pad(t.m)}:{pad(t.s)}</span>
        : <span className="hidden sm:inline">{endsLabel(sale)}</span>}
    </Link>
  );
}

function SaleTicker({ sale }) {
  const items = [sale.name.toUpperCase(), sale.same_price && sale.count === 1 ? `${sale.product.name.toUpperCase()} ${shortPrice(sale.product.price)}` : headline(sale), endsLabel(sale)];
  const row = [...items, ...items, ...items];
  return (
    <div className="overflow-hidden flex items-center" aria-hidden data-testid="sale-ticker"
      style={{ height: 58, borderBottom: "1px solid var(--ink)", background: "var(--paper)" }}>
      <div className="sale-ticker-track flex w-max">
        {[0, 1].map((k) => (
          <div key={k} className="flex items-center">
            {row.map((text, i) => (
              <span key={i} className="font-display flex items-center" style={{ fontSize: 20, whiteSpace: "nowrap" }}>
                <span style={{ padding: "0 24px" }}>{text}</span><Star size={18} spinning spinDuration={6} />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Tap a size and it's in the bag, right from the homepage. */
function HeroSizes({ product }) {
  const { addToCart } = useStore();
  const stock = product.stock && Object.keys(product.stock).length ? product.stock : null;
  const low = stock ? product.sizes.filter((s) => stock[s] > 0 && stock[s] <= 3) : [];
  const add = (s) => addToCart({
    product_id: product.slug, name: product.name, price: product.price, compare_at: product.compare_at,
    color: product.colors[0] || "", size: s, qty: 1, image: product.images[0],
  });
  return (
    <div className="mb-[26px]" data-testid="sale-hero-sizes">
      <p className="t-mono-xs mb-[10px]" style={{ color: "var(--muted-dark)" }}>
        TAP YOUR SIZE TO BAG IT{low.length > 0 && <span style={{ color: "#fff" }}> · {low.map((s) => `${stock[s]} LEFT IN ${s}`).join(" · ")}</span>}
      </p>
      <div className="flex flex-wrap" style={{ gap: 6 }}>
        {product.sizes.map((s) => {
          const out = stock ? !(stock[s] > 0) : false;
          return (
            <button key={s} type="button" disabled={out} onClick={() => add(s)} data-testid={`sale-size-${s}`}
              className="sale-chip" aria-label={out ? `${s}, sold out` : `Add size ${s} to bag`}>{s}</button>
          );
        })}
      </div>
    </div>
  );
}

/** Rotates through the product's photos. */
function HeroPhotos({ sale, reduced }) {
  const images = sale.product.images || [];
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reduced || images.length < 2) return undefined;
    const t = setInterval(() => setI((n) => (n + 1) % images.length), 3800);
    return () => clearInterval(t);
  }, [images.length, reduced]);
  if (!images.length) return null;
  const now = i % images.length;
  const before = (i + images.length - 1) % images.length;
  // Every photo stays loaded: the new one wipes down over the last one.
  return images.map((src, n) => (
    <motion.img key={src} src={src} srcSet={srcSet(src)} sizes="(min-width: 768px) 42vw, 100vw" alt={n === now ? sale.product.name : ""} aria-hidden={n !== now}
      className="absolute inset-0 w-full h-full object-cover" initial={false}
      style={{ objectPosition: "center 25%", zIndex: n === now ? 2 : n === before ? 1 : 0 }}
      animate={n === now && i > 0 && !reduced ? { clipPath: ["inset(0% 0% 100% 0%)", "inset(0% 0% 0% 0%)"], scale: [1.08, 1] } : { clipPath: "inset(0% 0% 0% 0%)", scale: 1 }}
      transition={n === now && !reduced ? { duration: 1.1, ease: EASE } : { duration: 0 }} />
  ));
}

/** Homepage hero while a sale is on. */
export function SaleHero({ sale, product }) {
  const reduced = useReducedMotion();
  const p = sale.product;
  const saving = p.compare_at - p.price;
  const quick = sale.count === 1 && product?.slug === p.slug && product.compare_at && !product.sold_out ? product : null;
  const fit = Math.max(0.5, Math.min(1, 10 / sale.name.length));
  const big = Math.min(1, 3.4 / shortPrice(p.price).length); // "$64.50" has to fit a phone too
  const priceSize = (min, vw, max) => `clamp(${Math.round(min * big)}px, ${(vw * big).toFixed(2)}vw, ${Math.round(max * big)}px)`;
  const title = `clamp(${Math.round(44 * Math.max(fit, 0.7))}px, ${(7 * fit).toFixed(2)}vw, ${Math.round(104 * fit)}px)`;
  // Short names stay on one line on a phone.
  const titleSize = sale.name.length <= 12 ? `min(${title}, calc((100vw - 40px) / ${(sale.name.length * 0.75).toFixed(2)}))` : fitSize(sale.name, title);
  const rise = (delay) => ({
    initial: reduced ? false : { y: 24, opacity: 0 }, animate: { y: 0, opacity: 1 },
    transition: reduced ? { duration: 0 } : { duration: 0.7, delay, ease: EASE },
  });
  return (
    <>
      <section className="grid md:grid-cols-[minmax(0,1fr)_42%] relative overflow-hidden" data-testid="sale-hero"
        style={{ background: "var(--black)", color: "var(--paper)" }}>
        <div className="relative overflow-hidden px-[20px] md:px-[50px] py-[32px] md:py-[56px] flex flex-col justify-center md:min-h-[min(78vh,720px)]">
          <div className="absolute pointer-events-none" aria-hidden style={{ right: "-18%", top: "-12%", color: "#171717", width: "88%", aspectRatio: "1" }}>
            <Star size="100%" spinning spinDuration={60} />
          </div>
          <div className="relative">
            <motion.p {...rise(0.05)} className="t-mono-sm mb-[14px]" style={{ color: "#BDBDBD" }}>[ {dateRange(sale)} ]</motion.p>
            <motion.h1 data-testid="sale-hero-title" className="font-display"
              style={{ fontSize: titleSize, lineHeight: 0.95, overflowWrap: "anywhere" }}
              initial={reduced ? false : { fontStretch: "62%", fontWeight: 300, opacity: 0 }}
              animate={{ fontStretch: "125%", fontWeight: 800, opacity: 1 }} transition={{ duration: 1.1, ease: EASE }}>
              {sale.name}
            </motion.h1>

            {sale.same_price ? (
              <div className="flex items-end flex-wrap mt-[22px] mb-[26px]" style={{ gap: "12px 26px" }}>
                <motion.span className="font-display" data-testid="sale-hero-price"
                  style={{ fontSize: priceSize(92, 12, 172), lineHeight: 0.8, display: "inline-block", transformOrigin: "left bottom" }}
                  initial={reduced ? false : { scale: 1.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.5, delay: 0.95, ease: EASE }}>
                  <span className="sr-only">Sale price </span>{shortPrice(p.price)}
                </motion.span>
                <span className="font-display relative inline-block"
                  style={{ fontSize: priceSize(44, 5.4, 80), lineHeight: 0.85, color: "transparent", WebkitTextStroke: "1.5px #8A8A8A" }}>
                  <span className="sr-only">Regular price </span>{shortPrice(p.compare_at)}
                  <motion.span aria-hidden className="absolute" style={{ left: "-6%", right: "-6%", top: "48%", height: 4, background: "#fff", rotate: -9, transformOrigin: "left center" }}
                    initial={reduced ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.35, delay: 0.7, ease: EASE }} />
                </span>
                <motion.span {...rise(1.25)} className="t-mono-sm" style={{ background: "#fff", color: "#111", padding: "7px 10px" }}>SAVE {shortPrice(saving)}</motion.span>
              </div>
            ) : (
              <p className="font-display mt-[20px] mb-[26px]" data-testid="sale-hero-price" style={{ fontSize: "clamp(40px, 5.6vw, 84px)", lineHeight: 0.95 }}>
                UP TO {sale.max_percent}% OFF
              </p>
            )}

            <motion.div {...rise(1.1)}>
              {sale.countdown && <div className="mb-[28px]"><SaleClock sale={sale} size={34} testid="sale-hero-clock" /></div>}
              {quick && <HeroSizes product={quick} />}
              <Link to={sale.count === 1 ? `/product/${p.slug}` : "/shop"} data-testid="sale-hero-cta" className="btn-primary" style={{ background: "#fff", color: "#111" }}>
                <span className="btn-star"><Star size={16} /></span>
                SHOP THE SALE
              </Link>
            </motion.div>
          </div>
        </div>
        <Link to={`/product/${p.slug}`} aria-label={`Shop ${p.name}`} data-cursor="VIEW" className="relative block overflow-hidden order-first md:order-none sale-hero-photo" style={{ background: "var(--flatlay)" }}>
          <HeroPhotos sale={sale} reduced={reduced} />
        </Link>
      </section>
      <SaleTicker sale={sale} />
    </>
  );
}

/** "Sale ends in" box above the size buttons on a product page. */
export function SaleStrip({ sale }) {
  if (!sale.countdown) return <p className="t-mono-sm mb-[30px]" data-testid="sale-strip" style={{ background: "var(--black)", color: "#fff", padding: "14px 16px" }}>{sale.name.toUpperCase()} · {endsLabel(sale)}</p>;
  return (
    <div className="flex items-center flex-wrap mb-[30px]" data-testid="sale-strip" style={{ background: "var(--black)", color: "#fff", padding: "16px 18px", gap: "12px 24px" }}>
      <span className="t-mono-xs">{sale.name.toUpperCase()}<br />ENDS IN</span>
      <SaleClock sale={sale} size={24} testid="sale-strip-clock" />
    </div>
  );
}
