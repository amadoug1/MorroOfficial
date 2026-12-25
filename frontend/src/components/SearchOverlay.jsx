import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useStore, api } from "../lib/store";
import { srcSet } from "@/lib/img";
import { Price } from "./Sale";
import { useScrollLock } from "@/lib/useScrollLock";

const RECOMMENDED = [
  ["Shop all", "/shop"],
  ["MORRO Archive Hoodie", "/product/mxxvi-hoodie"],
];

export function SearchOverlay() {
  const { searchOpen, setSearchOpen } = useStore();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null); // null while looking

  const field = useRef(null);
  useScrollLock(searchOpen);

  useEffect(() => {
    if (searchOpen) {
      field.current?.focus({ preventScroll: true });
    } else {
      setQuery("");
      setResults(null);
      field.current?.blur();
    }
  }, [searchOpen]);

  useEffect(() => {
    if (!query.trim()) {
      setResults(null);
      return undefined;
    }
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const { data } = await api.get("/products", { params: { q: query } });
        if (!stale) setResults(data);
      } catch {
        if (!stale) setResults([]);
      }
    }, 200);
    return () => { stale = true; clearTimeout(t); };
  }, [query]);

  const close = () => setSearchOpen(false);

  return (
    <div
      data-testid="search-overlay"
      className={`drawer-top fixed top-0 left-0 right-0 z-50 bg-white ${searchOpen ? "open" : ""}`}
      style={{
        borderBottom: "1px solid var(--ink)",
      }}
      data-lenis-prevent
    >
      <div className="px-[20px] md:px-[40px] pt-[25px] pb-[40px]">
        <div className="flex items-center gap-[15px]" style={{ borderBottom: "1px solid var(--ink)", paddingBottom: 12 }}>
          <input
            data-testid="search-input"
            ref={field}
            aria-label="Search the store"
            enterKeyHint="search"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
            placeholder="SEARCH"
            className="flex-1 min-w-0 bg-transparent outline-none font-display"
            style={{ fontSize: 24, letterSpacing: "-0.01em" }}
          />
          <button data-testid="search-close-button" className="tap t-mono-sm" style={{ color: "var(--muted)" }} onClick={close}>
            CLOSE
          </button>
        </div>

        {!query.trim() && (
          <div className="mt-[40px]">
            <p className="t-mono-xs mb-[20px]" style={{ color: "var(--muted)" }}>RECOMMENDATIONS</p>
            <div className="flex flex-col ">
              {RECOMMENDED.map(([label, to]) => (
                <Link key={label} to={to} data-testid={`search-rec-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`} className="t-mono-md" style={{ lineHeight: "44px", color: "var(--ink)" }} onClick={close}>
                  {label}
                </Link>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-[15px] mt-[40px] max-w-[600px]">
              <Link to="/lookbook" data-testid="search-tile-lookbook" onClick={close} className="block">
                <div className="overflow-hidden" style={{ aspectRatio: "4/5", background: "var(--flatlay)" }}>
                  <img src="/brand/lookbook-01.jpg" srcSet={srcSet("/brand/lookbook-01.jpg")} sizes="(min-width: 768px) 20vw, 50vw" alt="Lookbook" className="w-full h-full object-cover" loading="lazy" />
                </div>
                <p className="t-mono-xs mt-[10px]">LOOKBOOK</p>
              </Link>
              <Link to="/product/mxxvi-hoodie" data-testid="search-tile-product" onClick={close} className="block">
                <div className="overflow-hidden" style={{ aspectRatio: "4/5", background: "var(--flatlay)" }}>
                  <img src="/brand/hoodie-01-flatlay.jpg" srcSet={srcSet("/brand/hoodie-01-flatlay.jpg")} sizes="(min-width: 768px) 20vw, 50vw" alt="Product" className="w-full h-full object-cover" loading="lazy" />
                </div>
                <p className="t-mono-xs mt-[10px]">001 — THE HOODIE</p>
              </Link>
            </div>
          </div>
        )}

        {query.trim() && (
          <div className="mt-[40px]">
            <p className="t-mono-xs mb-[20px]" style={{ color: "var(--muted)" }} data-testid="search-results-count">
              {results ? `${results.length} ${results.length === 1 ? "RESULT" : "RESULTS"}` : "SEARCHING…"}
            </p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-[10px] md:gap-[15px]">
              {(results || []).map((p) => (
                <Link key={p.id} to={`/product/${p.slug}`} data-testid={`search-result-${p.slug}`} onClick={close}>
                  <div style={{ aspectRatio: "4/5", background: "var(--flatlay)" }}>
                    <img src={p.images[0]} srcSet={srcSet(p.images[0])} sizes="(min-width: 768px) 20vw, 50vw" alt={p.name} className="w-full h-full object-cover" loading="lazy" />
                  </div>
                  <p className="t-mono-sm mt-[10px]">{p.name}</p>
                  <div className="mt-[5px]"><Price product={p} /></div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
