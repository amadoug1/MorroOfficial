import { useState } from "react";
import { Link } from "react-router-dom";
import { useStore } from "../lib/store";
import { srcSet } from "@/lib/img";
import { Price } from "./Sale";

export function ProductCard({ product, quickAdd = false }) {
  const { addToCart } = useStore();
  const [loaded, setLoaded] = useState(false);
  const hasSecond = product.images.length > 1;
  const stock = product.stock && Object.keys(product.stock).length ? product.stock : null;
  const gone = (s) => product.sold_out || (stock ? !(stock[s] > 0) : false);

  const pickSize = (s, e) => {
    const card = e.currentTarget.closest(`[data-testid="product-card-${product.slug}"]`);
    const rect = card?.querySelector("img")?.getBoundingClientRect();
    addToCart({
      product_id: product.slug,
      name: product.name,
      price: product.price,
      compare_at: product.compare_at,
      color: product.colors[0] || "",
      size: s,
      qty: 1,
      image: product.images[0],
    }, rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height, img: product.images[0] } : null);
  };

  return (
    <div data-testid={`product-card-${product.slug}`} className="group">
      <Link to={`/product/${product.slug}`} className="block" data-cursor="VIEW">
        <div className="relative overflow-hidden" style={{ aspectRatio: "4/5", background: "var(--flatlay)" }}>
          <img
            src={product.images[0]} srcSet={srcSet(product.images[0])} sizes="(min-width: 768px) 420px, 100vw"
            alt={product.name}
            loading="lazy"
            onLoad={() => setLoaded(true)}
            className={`img-fade ${loaded ? "loaded" : ""} w-full h-full object-cover`}
          />
          {hasSecond && (
            <img
              src={product.images[1]} srcSet={srcSet(product.images[1])} sizes="(min-width: 768px) 420px, 100vw"
              alt=""
              loading="lazy"
              aria-hidden
              className="card-wipe absolute inset-0 w-full h-full object-cover"
            />
          )}
          <span className="badge badge-new absolute top-[10px] left-[10px] z-[1]" data-testid={`badge-new-${product.slug}`}>{product.sold_out ? "SOLD OUT" : product.compare_at ? "SALE" : "NEW"}</span>
          {quickAdd && (
            <div
              className="quick-add-bar absolute bottom-0 left-0 right-0 items-center justify-between px-[12px]"
              style={{ background: "var(--black)", height: 46, zIndex: 1 }}
              onClick={(e) => e.preventDefault()}
            >
              <span className="t-mono-xs" style={{ color: "var(--paper)" }}>QUICK ADD</span>
              <span className="flex" style={{ gap: 8 }}>
                {product.sizes.map((s) => (
                  <button
                    key={s}
                    data-testid={`quickadd-size-${product.slug}-${s}`}
                    className="t-mono-sm"
                    disabled={gone(s)}
                    aria-label={gone(s) ? `${s}, sold out` : `Add size ${s} to bag`}
                    style={{ color: gone(s) ? "#8A8A8A" : "var(--paper)", textDecoration: gone(s) ? "line-through" : "none", padding: "4px 6px" }}
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); pickSize(s, e); }}
                  >
                    {s}
                  </button>
                ))}
              </span>
            </div>
          )}
        </div>
      </Link>
      <div className="mt-[10px]">
        <div className="flex flex-wrap justify-between items-baseline" style={{ gap: "4px 10px" }}>
          <Link to={`/product/${product.slug}`}>
            <p className="t-mono-sm">{product.name}</p>
          </Link>
          <Price product={product} />
        </div>
        <p className="t-mono-xs mt-[5px]" style={{ color: "var(--muted)" }}>{(product.colors[0] || "").toUpperCase()}</p>
        {quickAdd && (
          <div className="quick-add-tap mt-[16px]" data-testid={`quickadd-m-${product.slug}`}>
            <p className="t-mono-xs mb-[8px]" style={{ color: "var(--muted)" }}>{product.sold_out ? "SOLD OUT" : "TAP YOUR SIZE TO BAG IT"}</p>
            <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(48px, 1fr))", gap: 6 }}>
              {product.sizes.map((s) => (
                <button
                  key={s}
                  type="button"
                  data-testid={`quickadd-size-m-${product.slug}-${s}`}
                  className={`size-chip ${gone(s) ? "soldout" : ""}`}
                  style={{ width: "100%", height: 48 }}
                  disabled={gone(s)}
                  aria-label={gone(s) ? `${s}, sold out` : `Add size ${s} to bag`}
                  onClick={(e) => pickSize(s, e)}
                >
                  <span>{s}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
