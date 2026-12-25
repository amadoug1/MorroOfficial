import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Minus, ChevronLeft, ChevronRight } from "lucide-react";
import { useRef } from "react";
import { api, getFresh, useStore } from "../lib/store";
import { Star, BecomingHeadline, fitSize, FocusImage, DrawRule, EASE, Wipe } from "../components/Star";
import { srcSet } from "@/lib/img";
import { useScrollLock } from "@/lib/useScrollLock";
import { usePageTitle } from "@/lib/usePageTitle";
import { FIT_NOTES, SHIPPING_SUMMARY, MODELS } from "@/lib/policies";
import { EmailCapture } from "../components/EmailCapture";
import { Price, SaleStrip, shortPrice } from "../components/Sale";

function Accordion({ title, children, id, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{ borderTop: "1px solid var(--hairline)" }} data-testid={`accordion-${id}`}>
      <button
        data-testid={`accordion-toggle-${id}`}
        className="w-full flex items-center justify-between py-[15px]"
        onClick={() => setOpen(!open)}
      >
        <span className="t-mono-sm">{title}</span>
        <motion.span animate={{ rotate: open ? 45 : 0 }} transition={{ duration: 0.3, ease: EASE }} className="inline-flex">
          <Plus size={14} strokeWidth={1} />
        </motion.span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: EASE }}
            className="overflow-hidden"
          >
            <div className="pb-[20px] t-body-copy" style={{ color: "var(--muted)" }}>{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// The close-up of the circle M on the sleeve is the fifth photo.
const SLEEVE = 4;

const SEEN_IN = [
  [3, "/brand/lookbook-03.jpg"],
  [9, "/brand/lookbook-09.jpg"],
  [5, "/brand/lookbook-05.jpg"],
  [7, "/brand/lookbook-07.jpg"],
];

/* 9b: fullscreen viewer. Swipe between photos, tap or pinch to zoom, drag to look around, pull down to close. */
const REST = { scale: 1, x: 0, y: 0 };

function Viewer({ images, index, onClose, onNav }) {
  const [view, setView] = useState(REST);
  const [touching, setTouching] = useState(false);
  const stage = useRef(null);
  const live = useRef(REST); // same as `view`, readable inside pointer events
  const points = useRef(new Map());
  const start = useRef(null);
  useScrollLock(true);

  const show = (v) => { live.current = v; setView(v); };

  // Keeps a zoomed photo from being dragged off the screen.
  const bounded = ({ scale, x, y }) => {
    const box = stage.current.getBoundingClientRect();
    const [mx, my] = [(box.width * (scale - 1)) / 2, (box.height * (scale - 1)) / 2];
    return { scale, x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) };
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") onNav(1);
      if (e.key === "ArrowLeft") onNav(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onNav]);

  useEffect(() => { show(REST); }, [index]);

  const spread = () => {
    const [a, b] = [...points.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  };

  // Start (or restart) a gesture from where the fingers are now.
  const begin = (moved) => {
    const [p] = [...points.current.values()];
    start.current = { x: p.x, y: p.y, view: live.current, spread: points.current.size > 1 ? spread() : 0, moved };
  };

  const down = (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setTouching(true);
    begin(points.current.size > 1);
  };

  const move = (e) => {
    if (!points.current.has(e.pointerId) || !start.current) return;
    points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const s = start.current;
    if (points.current.size > 1) {
      const scale = Math.max(1, Math.min(4, (s.view.scale * spread()) / s.spread));
      show(bounded({ ...s.view, scale }));
      return;
    }
    const [dx, dy] = [e.clientX - s.x, e.clientY - s.y];
    if (Math.hypot(dx, dy) > 8) s.moved = true;
    if (!s.moved) return;
    if (s.view.scale > 1) show(bounded({ scale: s.view.scale, x: s.view.x + dx, y: s.view.y + dy }));
    else show(Math.abs(dx) > Math.abs(dy) ? { scale: 1, x: dx, y: 0 } : { scale: 1, x: 0, y: Math.max(0, dy) });
  };

  const up = (e) => {
    if (!points.current.delete(e.pointerId)) return;
    if (points.current.size) { begin(true); return; } // one finger of a pinch lifted
    setTouching(false);
    const s = start.current;
    start.current = null;
    const now = live.current;
    if (e.type === "pointercancel") { if (now.scale === 1) show(REST); return; }
    if (!s.moved) { show(now.scale > 1 ? REST : { ...REST, scale: 2 }); return; }
    if (now.scale > 1) return;
    if (Math.abs(now.x) > 50) { onNav(now.x < 0 ? 1 : -1); return; }
    if (now.y > 110) { onClose(); return; }
    show(REST);
  };

  const arrow = "absolute top-1/2 -translate-y-1/2 z-[2] flex items-center justify-center";
  return (
    <motion.div
      className="fixed inset-0 z-[95] flex items-center justify-center overflow-hidden"
      style={{ background: "var(--black)", color: "var(--paper)" }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-label="Product photos"
      data-testid="image-viewer"
    >
      <span className="t-mono-sm absolute left-[20px] z-[2] flex items-center pointer-events-none" style={{ top: "calc(6px + env(safe-area-inset-top))", height: 48, mixBlendMode: "difference" }} data-testid="viewer-counter">
        {String(index + 1).padStart(2, "0")} / {String(images.length).padStart(2, "0")}
      </span>
      <button className="t-mono-sm absolute right-0 z-[2] px-[20px]" style={{ top: "calc(6px + env(safe-area-inset-top))", height: 48, mixBlendMode: "difference" }} onClick={onClose} data-testid="viewer-close">
        CLOSE
      </button>
      <button className={`${arrow} left-0 md:left-[8px]`} style={{ width: 48, height: 64, mixBlendMode: "difference" }} onClick={() => onNav(-1)} aria-label="Previous" data-testid="viewer-prev">
        <ChevronLeft size={28} strokeWidth={1} />
      </button>
      <button className={`${arrow} right-0 md:right-[8px]`} style={{ width: 48, height: 64, mixBlendMode: "difference" }} onClick={() => onNav(1)} aria-label="Next" data-testid="viewer-next">
        <ChevronRight size={28} strokeWidth={1} />
      </button>
      <div
        ref={stage}
        className="absolute inset-0 flex items-center justify-center"
        style={{ touchAction: "none", cursor: view.scale > 1 ? "grab" : "zoom-in" }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onWheel={(e) => {
          if (e.deltaY < 0 && view.scale === 1) show({ ...REST, scale: 2 });
          if (e.deltaY > 0 && view.scale > 1) show(REST);
        }}
        data-testid="viewer-stage"
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={index}
            initial={{ x: 40, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: EASE }}
          >
            <img
              src={images[index]}
              alt=""
              className="viewer-photo object-contain select-none pointer-events-none"
              style={{
                transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
                transition: touching ? "none" : "transform 250ms cubic-bezier(0.16, 1, 0.3, 1)",
                WebkitTouchCallout: "none",
              }}
              draggable={false}
              data-testid="viewer-photo"
            />
          </motion.div>
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

/* 9c: mobile sticky buy bar */
function StickyBuyBar({ product, size, soldOut, onPick, visible }) {
  if (!visible) return null;
  return (
    <motion.div
      className="fixed bottom-0 left-0 right-0 z-40 flex md:hidden items-center justify-between gap-[12px] pl-[20px] pr-[12px]"
      style={{ background: "var(--black)", height: "calc(60px + env(safe-area-inset-bottom))", paddingBottom: "env(safe-area-inset-bottom)" }}
      initial={{ y: "100%" }}
      animate={{ y: 0 }}
      exit={{ y: "100%" }}
      transition={{ duration: 0.3, ease: EASE }}
      data-testid="sticky-buy-bar"
    >
      <span className="t-mono-xs min-w-0" style={{ color: "var(--paper)", lineHeight: 1.5 }}>
        <span className="block truncate">{product.name.toUpperCase()}</span>
        {shortPrice(product.price)}{product.compare_at && <s className="ml-[6px]" style={{ color: "var(--muted-dark)" }}>{shortPrice(product.compare_at)}</s>}
      </span>
      <button
        data-testid="sticky-add-button"
        className="font-display"
        style={{ background: "var(--paper)", color: "var(--black)", fontWeight: 700, fontSize: 12, textTransform: "uppercase", height: 44, padding: "0 16px", whiteSpace: "nowrap", flexShrink: 0 }}
        onClick={onPick}
      >
        {soldOut ? "NOTIFY ME" : size ? `ADD — ${size}` : "SELECT SIZE"}
      </button>
    </motion.div>
  );
}

export default function ProductPage() {
  const { slug } = useParams();
  const { addToCart, sale, saleKey } = useStore();
  const [product, setProduct] = useState(null);
  const [missing, setMissing] = useState(false);
  const [size, setSize] = useState("");
  const [imgIndex, setImgIndex] = useState(0);
  const [viewer, setViewer] = useState(-1);
  const [showSticky, setShowSticky] = useState(false);
  const [addBtn, setAddBtn] = useState(null);
  const [addBtnInView, setAddBtnInView] = useState(false);
  const sizeRef = useRef(null);
  const carousel = useRef(null);

  // The button only exists once the product has loaded, so watch it from the moment it appears.
  useEffect(() => {
    if (!addBtn) return undefined;
    const io = new IntersectionObserver(([e]) => setAddBtnInView(e.isIntersecting), { threshold: 0.5, rootMargin: "0px 0px -60px 0px" });
    io.observe(addBtn);
    return () => { io.disconnect(); setAddBtnInView(false); };
  }, [addBtn]);

  useEffect(() => {
    setProduct(null);
    setMissing(false);
    setImgIndex(0);
    setSize("");
    setViewer(-1);
    window.scrollTo(0, 0);
    api.get(`/products/${slug}`).then(({ data }) => setProduct(data)).catch(() => setMissing(true));
  }, [slug]);

  // A sale started or ended while this page was open: update the price, keep the chosen size.
  const shownSale = useRef(saleKey);
  useEffect(() => {
    if (shownSale.current === saleKey) return undefined;
    return getFresh(`/products/${slug}`, undefined, (data) => { shownSale.current = saleKey; setProduct(data); });
  }, [saleKey, slug]);

  useEffect(() => {
    setShowSticky(!addBtnInView && !!product);
  }, [addBtnInView, product]);

  // The buy bar covers the bottom of the screen on phones; the footer and scroll star make room for it.
  useEffect(() => {
    if (!product || !window.matchMedia("(max-width: 767px)").matches) return undefined;
    document.documentElement.style.setProperty("--buy-bar", "60px");
    return () => document.documentElement.style.removeProperty("--buy-bar");
  }, [product]);

  usePageTitle(product?.name);

  if (missing) {
    return (
      <div className="flex flex-col items-center justify-center text-center px-[20px]" style={{ minHeight: "60vh" }} data-testid="product-missing">
        <p className="t-mono-sm mb-[20px]">THIS PIECE ISN'T AVAILABLE RIGHT NOW.</p>
        <Link to="/shop" className="btn-primary">SHOP ALL</Link>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="flex items-center justify-center" style={{ minHeight: "60vh" }} data-testid="product-loading">
        <Star size={24} spinning spinDuration={1.2} style={{ color: "var(--ink)" }} />
      </div>
    );
  }

  const gallery = [
    { src: product.images[0], label: "" },
    { src: product.images[1], label: "" },
    { src: product.images[2], label: "" },
    { src: product.images[3], label: "" },
    { src: product.images[4], label: "" },
    { src: "/brand/lookbook-02.jpg", label: "AS SEEN IN LOOK 02" },
  ].filter((g) => g.src);

  const stock = product.stock && Object.keys(product.stock).length ? product.stock : null;
  const sizeStock = size && stock ? stock[size] : null;
  const unavailable = !!product.sold_out || sizeStock === 0;

  const add = (e) => {
    if (!size || unavailable) return;
    // Fly the photo that's on screen into the bag. If none is, just open the bag.
    const img = [...document.querySelectorAll(`[data-testid="product-carousel"] button:nth-child(${imgIndex + 1}) img, [data-testid="gallery-img-0"] img`)].find((i) => i.offsetParent);
    const box = img?.getBoundingClientRect();
    const rect = box && box.width && box.bottom > 0 && box.top < window.innerHeight ? box : null;
    addToCart({
      product_id: product.slug,
      name: product.name,
      price: product.price,
      compare_at: product.compare_at,
      color: product.colors[0] || "",
      size,
      qty: 1,
      image: product.images[0],
    }, rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height, img: product.images[0] } : null);
  };

  const stickyPick = () => {
    if (unavailable) {
      document.querySelector('[data-testid="restock-alert"]')?.scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (size) {
      add();
    } else {
      sizeRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  return (
    <div data-testid="product-page">
      <div className="px-[20px] md:px-[40px] pt-[20px] pb-[60px]">
        <p className="t-mono-xs mb-[16px] md:mb-[25px]" style={{ color: "var(--muted)" }} data-testid="breadcrumb">
          SHOP / {product.name.toUpperCase()}
        </p>
        <div className="grid md:grid-cols-[1fr_460px]" style={{ gap: 40 }}>
          {/* Gallery */}
          <div>
            <div className="hidden md:grid grid-cols-2" style={{ gap: 8 }}>
              {gallery.map((g, i) => (
                <Wipe key={i} duration={1} delay={(i % 2) * 0.08} margin="-60px">
                  <button
                    className="relative block w-full"
                    style={{ aspectRatio: "4/5", background: "var(--flatlay)", overflow: "hidden" }}
                    onClick={() => setViewer(i)}
                    data-testid={`gallery-img-${i}`}
                    data-cursor="VIEW"
                  >
                    <img src={g.src} srcSet={srcSet(g.src)} sizes="(min-width: 768px) 50vw, 100vw" alt={`${product.name} ${i + 1}`} className="w-full h-full object-cover" loading={i < 2 ? "eager" : "lazy"} />
                    {g.label && (
                      <span className="t-mono-xs absolute bottom-[10px] left-[10px] px-[8px] py-[4px]" style={{ background: "var(--paper)", color: "var(--ink)" }}>
                        {g.label}
                      </span>
                    )}
                  </button>
                </Wipe>
              ))}
            </div>
            <div className="md:hidden relative" style={{ background: "var(--flatlay)" }}>
              <div
                ref={carousel}
                className="scroll-row !gap-0 snap-x snap-mandatory"
                onScroll={(e) => setImgIndex(Math.round(e.target.scrollLeft / e.target.clientWidth))}
                data-testid="product-carousel"
              >
                {gallery.map((g, i) => (
                  <button key={i} className="w-full shrink-0 snap-center relative" style={{ aspectRatio: "4/5" }} onClick={() => setViewer(i)}>
                    <img src={g.src} srcSet={srcSet(g.src)} sizes="(min-width: 768px) 50vw, 100vw" alt={`${product.name} ${i + 1}`} className="w-full h-full object-cover" loading={i === 0 ? "eager" : "lazy"} />
                    {g.label && (
                      <span className="t-mono-xs absolute bottom-[10px] left-[10px] px-[8px] py-[4px]" style={{ background: "var(--paper)", color: "var(--ink)" }}>
                        {g.label}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              <div className="absolute bottom-[15px] left-0 right-0 flex justify-center pointer-events-none" style={{ gap: 8, mixBlendMode: "difference" }}>
                {gallery.map((_, i) => (
                  <span key={i} data-testid={`carousel-dot-${i}`} style={{ width: i === imgIndex ? 16 : 5, height: 5, background: "#fff", opacity: i === imgIndex ? 1 : 0.4, transition: "width 200ms ease" }} />
                ))}
              </div>
            </div>
          </div>

          {/* Info column */}
          <div>
            <div className="md:sticky" style={{ top: 20 }}>
              <p className="t-mono-sm mb-[15px]" style={{ color: "var(--muted)" }} data-testid="product-drop-label">[ MORRO OFFICIAL ]</p>
              <h1 className="mb-[15px]" data-testid="product-name">
                <BecomingHeadline style={{ fontSize: fitSize(product.name, "38px"), lineHeight: 1 }}>
                  {product.name.toUpperCase()}
                </BecomingHeadline>
              </h1>
              {product.compare_at ? (
                <div className="flex items-center flex-wrap mb-[8px]" data-testid="product-price" style={{ gap: "6px 16px" }}>
                  <span className="font-display" style={{ fontSize: 40, lineHeight: 1 }}><span className="sr-only">Sale price </span>{shortPrice(product.price)}</span>
                  <s className="font-mono" style={{ fontSize: 18, color: "var(--muted)" }}><span className="sr-only">Regular price </span>${product.compare_at.toFixed(2)}</s>
                  <span className="t-mono-xs" style={{ background: "var(--ink)", color: "#fff", padding: "6px 9px" }}>SAVE {shortPrice(product.compare_at - product.price)}</span>
                </div>
              ) : (
                <Price product={product} suffix=" USD" testid="product-price" className="font-mono mb-[5px] text-[18px] !font-medium" />
              )}
              <p className="t-mono-sm mb-[30px]" style={{ color: "var(--muted)" }} data-testid="shipping-note">
                + USPS SHIPPING AT CHECKOUT
              </p>
              {sale && product.compare_at && <SaleStrip sale={sale} />}

              {/* Authenticity note */}
              <button
                data-testid="auth-note"
                className="auth-note w-full flex items-center text-left mb-[30px]"
                style={{ border: "1px solid var(--ink)", padding: 14, gap: 14, background: "transparent" }}
                onClick={() => {
                  // Desktop shows every photo; phones swipe through them one at a time.
                  const strip = carousel.current;
                  const onPhone = strip?.offsetParent;
                  const target = onPhone ? strip.children[SLEEVE] : document.querySelector(`[data-testid="gallery-img-${SLEEVE}"]`);
                  if (!target) return;
                  if (onPhone) strip.scrollTo({ left: target.offsetLeft, behavior: "smooth" });
                  (onPhone ? strip : target).scrollIntoView({ behavior: "smooth", block: "center" });
                  target.classList.add("sleeve-highlight");
                  setTimeout(() => target.classList.remove("sleeve-highlight"), 1800);
                }}
              >
                <motion.img
                  src="/brand/morro-mark-black.png"
                  alt=""
                  style={{ width: 40, height: 40, display: "block", flexShrink: 0 }}
                  whileHover={{ rotate: 360 }}
                  transition={{ duration: 1.2, ease: "linear" }}
                />
                <span className="t-body-copy" style={{ fontSize: 12, color: "#2A2A2A" }}>
                  Look for the circle M on the sleeve.{" "}
                  <span style={{ textDecoration: "underline", textUnderlineOffset: 3 }}>See the detail →</span>
                </span>
              </button>

              <p className="t-mono-sm mb-[10px]" style={{ color: "var(--muted)" }}>
                COLOR — <span style={{ color: "var(--ink)" }} data-testid="product-color-name">{(product.colors[0] || "").toUpperCase()}</span>
              </p>
              <div className="mb-[30px]">
                <span
                  data-testid="color-swatch-0"
                  className="inline-block"
                  style={{ width: 44, height: 44, background: product.color_hexes[0] || "#111", border: "1px solid var(--hairline)" }}
                />
              </div>

              <div className="flex items-baseline justify-between mb-[10px]">
                <p className="t-mono-sm" style={{ color: "var(--muted)" }}>SIZE</p>
                <Link to="/client-services" data-testid="size-guide-link" className="tap t-mono-xs" style={{ color: "var(--ink)", textDecoration: "underline", textUnderlineOffset: 3 }}>
                  SIZE GUIDE
                </Link>
              </div>
              <div className="flex flex-wrap mb-[15px]" style={{ gap: 5 }} ref={sizeRef}>
                {product.sizes.map((s) => {
                  const sStock = stock ? stock[s] : null;
                  const soldOut = sStock === 0;
                  return (
                    <button
                      key={s}
                      data-testid={`size-option-${s}`}
                      className={`size-chip ${size === s ? "selected" : ""} ${soldOut ? "soldout" : ""}`}
                      onClick={() => setSize(s)}
                      aria-label={soldOut ? `${s}, sold out` : s}
                    >
                      <span>{s}</span>
                    </button>
                  );
                })}
              </div>

              <p className="t-mono-xs mb-[15px]" data-testid="model-sizes" style={{ color: "var(--muted)", lineHeight: 1.7 }}>
                FIT GUIDE: {MODELS.map((m) => `${m.name.toUpperCase()} IS ${m.height} AND WEARS ${m.size}`).join(" · ")}
              </p>

              {size && (
                <p className="t-mono-xs mb-[15px]" data-testid="size-status" style={{ color: "var(--muted)" }}>
                  SIZE {size} — {sizeStock !== null && sizeStock !== undefined
                    ? sizeStock === 0
                      ? "SOLD OUT"
                      : sizeStock <= 3
                      ? `ONLY ${sizeStock} LEFT`
                      : "IN STOCK · SHIPS IN 2–4 BUSINESS DAYS"
                    : "IN STOCK · SHIPS IN 2–4 BUSINESS DAYS"}
                  {sizeStock !== null && sizeStock !== undefined && sizeStock > 0 && sizeStock <= 3 && (
                    <span className="badge badge-lowstock ml-[8px]">LOW STOCK</span>
                  )}
                </p>
              )}

              <span ref={setAddBtn} className="block">
                <button
                  data-testid="add-to-bag-button"
                  className={size && sizeStock !== 0 ? "btn-primary w-full" : "btn-disabled w-full"}
                  style={{ height: 56 }}
                  onClick={add}
                  disabled={product.sold_out || sizeStock === 0}
                >
                  {size && !product.sold_out && sizeStock !== 0 && <span className="btn-star"><Star size={16} /></span>}
                  {product.sold_out ? "SOLD OUT" : sizeStock === 0 ? `SIZE ${size} SOLD OUT` : size ? `ADD TO BAG — ${size}` : "SELECT A SIZE"}
                </button>
              </span>
              <p className="t-mono-xs mt-[10px]" style={{ color: "var(--muted)" }} data-testid="no-returns">
                ALL SALES FINAL · NO RETURNS OR REFUNDS · <Link to="/returns" className="tap" style={{ textDecoration: "underline", textUnderlineOffset: 3 }}>DETAILS</Link>
              </p>

              {(product.sold_out || sizeStock === 0) && (
                <div className="mt-[20px] p-[20px]" style={{ background: "var(--studio)" }} data-testid="restock-alert">
                  <p className="t-mono-sm mb-[6px]">{product.sold_out ? "GET IT WHEN IT'S BACK" : `SIZE ${size} WHEN IT'S BACK`}</p>
                  <p className="t-mono-xs mb-[15px]" style={{ color: "var(--muted)" }}>RESTOCKS GO TO THE LIST FIRST.</p>
                  <EmailCapture
                    key={`${product.slug}-${size || "all"}`}
                    source="restock"
                    tag={`restock:${product.slug}${product.sold_out || !size ? "" : `:${size}`}`}
                    buttonLabel="NOTIFY ME"
                    compact
                    smsLabel="ALSO TEXT ME WHEN IT'S BACK"
                    successText="YOU'LL HEAR FIRST WHEN IT'S BACK."
                  />
                </div>
              )}

              <div className="mt-[40px]">
                <Accordion title="DETAILS" id="details" defaultOpen>
                  {product.description && <p>{product.description}</p>}
                  {(product.details || []).length > 0 && (
                    <ul className="mt-[12px]" style={{ listStyle: "none", padding: 0 }}>
                      {product.details.map((d) => <li key={d} className="py-[3px]">— {d}</li>)}
                    </ul>
                  )}
                </Accordion>
                <Accordion title="SIZE & FIT" id="size-fit">
                  <p>{product.fit_notes || FIT_NOTES}</p>
                  <ul className="mt-[12px]" style={{ listStyle: "none", padding: 0 }}>
                    {MODELS.map((m) => <li key={m.name} className="py-[3px]">— {m.name} is {m.height} and wears size {m.size}</li>)}
                  </ul>
                </Accordion>
                <Accordion title="SHIPPING & NO RETURNS" id="shipping">
                  <p>{SHIPPING_SUMMARY}</p>
                  <p className="mt-[12px]">
                    <Link to="/shipping" style={{ textDecoration: "underline", textUnderlineOffset: 3 }}>Shipping</Link>
                    {" · "}
                    <Link to="/returns" style={{ textDecoration: "underline", textUnderlineOffset: 3 }}>Returns policy</Link>
                  </p>
                </Accordion>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Seen in lookbook */}
      <section className="px-[20px] md:px-[40px] pb-[60px]" data-testid="seen-in-lookbook">
        <div className="flex items-end md:items-baseline justify-between gap-[16px] mb-[15px]">
          <h2>
            <BecomingHeadline nowrap style={{ fontSize: 24, lineHeight: 1.1 }}>SEEN IN THE <br className="md:hidden" />LOOKBOOK</BecomingHeadline>
          </h2>
          <Link to="/lookbook" className="tap t-mono-xs whitespace-nowrap" data-testid="seen-view-all">VIEW ALL →</Link>
        </div>
        <DrawRule style={{ marginBottom: 25 }} />
        <div className="grid grid-cols-2 md:grid-cols-4" style={{ gap: 8 }}>
          {SEEN_IN.map(([n, src]) => (
            <Link key={n} to="/lookbook" data-testid={`seen-look-${n}`} data-cursor="VIEW">
              <FocusImage src={src} alt={`Look ${n}`} style={{ aspectRatio: "4/5", background: "var(--flatlay)" }} />
              <p className="t-mono-xs mt-[10px]" style={{ color: "var(--muted)" }}>LOOK {String(n).padStart(2, "0")}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* Fullscreen viewer */}
      <AnimatePresence>
        {viewer >= 0 && (
          <Viewer
            images={gallery.map((g) => g.src)}
            index={viewer}
            onClose={() => setViewer(-1)}
            onNav={(d) => setViewer((v) => (v + d + gallery.length) % gallery.length)}
          />
        )}
      </AnimatePresence>

      {/* Mobile sticky buy bar */}
      <AnimatePresence>
        {showSticky && <StickyBuyBar product={product} size={size} soldOut={unavailable} onPick={stickyPick} visible />}
      </AnimatePresence>
    </div>
  );
}
