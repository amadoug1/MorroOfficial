import { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import axios from "axios";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

export const api = axios.create({ baseURL: API, withCredentials: true });

export const ADMIN_TOKEN_KEY = "morro_admin_token";
export const DROP_PASS_KEY = "morro_drop_pass";
const PREVIEW_KEY = "morro_admin_preview";

// Cookies can be blocked cross-site, so also send stored tokens as headers.
api.interceptors.request.use((config) => {
  try {
    const admin = localStorage.getItem(ADMIN_TOKEN_KEY);
    const pass = localStorage.getItem(DROP_PASS_KEY);
    if (admin) config.headers.Authorization = `Bearer ${admin}`;
    if (pass) config.headers["X-Drop-Pass"] = pass;
  } catch { /* storage unavailable */ }
  return config;
});

const StoreContext = createContext(null);

const MOST = 10; // the server takes up to 10 of one size
/** How many of this bag line can be bought right now. */
export const lineLimit = (l) => Math.min(MOST, l.max ?? MOST);
const stockOf = (p, size) => {
  if (p.sold_out) return 0;
  return p.stock && Object.keys(p.stock).length ? Number(p.stock[size]) || 0 : MOST;
};

/** GET that keeps trying after a dropped connection, so prices never get stuck. Returns a cancel function. */
export function getFresh(url, config, onData, onFail) {
  let stopped = false;
  let timer;
  const go = () => api.get(url, config)
    .then(({ data }) => { if (!stopped) onData(data); })
    .catch((e) => {
      if (stopped) return;
      onFail?.(e);
      if (!e.response || e.response.status >= 500) timer = setTimeout(go, 8000);
    });
  go();
  return () => { stopped = true; clearTimeout(timer); };
}

export function StoreProvider({ children }) {
  const [cart, setCart] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("morro_cart") || "[]");
      return saved.map((l) => ({ ...l, qty: Math.min(MOST, l.qty) }));
    } catch {
      return [];
    }
  });
  const [cartOpen, setCartOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [regionOpen, setRegionOpen] = useState(false);
  const [region, setRegion] = useState(() => localStorage.getItem("morro_region") || "United States (USD)");
  const [settings, setSettings] = useState(null);

  useEffect(() => {
    localStorage.setItem("morro_cart", JSON.stringify(cart));
  }, [cart]);

  useEffect(() => {
    localStorage.setItem("morro_region", region);
  }, [region]);

  const refreshSettings = useCallback(
    () => api.get("/settings").then(({ data }) => {
      // How far this device's clock is from ours, so sale countdowns are right on every phone.
      if (data.sale) data.sale.offset = Date.parse(data.sale.now) - Date.now();
      setSettings(data);
    }).catch(() => setSettings((s) => s || {})), // a dropped connection keeps what's on screen
    []
  );

  // The live sale, or null. Goes away on its own at the end time, without waiting for the next check.
  const [endedSale, setEndedSale] = useState("");
  const liveSale = settings?.sale || null;
  const saleKey = liveSale && endedSale !== liveSale.ends_at + liveSale.rev ? liveSale.rev + liveSale.ends_at : "";
  const sale = saleKey ? liveSale : null;
  useEffect(() => {
    if (!sale) return undefined;
    const left = Date.parse(sale.ends_at) - Date.now() - (sale.offset || 0);
    if (left > 86400000) return undefined; // settings are re-read every minute anyway
    const t = setTimeout(() => { setEndedSale(sale.ends_at + sale.rev); refreshSettings(); }, Math.max(0, left) + 1000);
    return () => clearTimeout(t);
  }, [sale, refreshSettings]);

  // Bags are kept in the browser, so bring saved prices and stock up to date on load, when the bag
  // is opened, and when a sale starts or ends.
  const settingsReady = !!settings;
  const hasCart = cart.length > 0;
  useEffect(() => {
    if (!settingsReady || !hasCart) return undefined;
    return getFresh("/products", undefined, (data) => {
      const bySlug = Object.fromEntries(data.map((p) => [p.slug, p]));
      setCart((prev) => prev.map((l) => {
        const p = bySlug[l.product_id];
        return p ? { ...l, price: p.price, compare_at: p.compare_at || null, max: stockOf(p, l.size) } : l;
      }));
    });
  }, [settingsReady, hasCart, saleKey, cartOpen]);

  // Keep every open tab in sync: re-check on load, when the tab regains focus, and every minute,
  // so visitors flip to/from the countdown without reloading when Drop Mode changes.
  useEffect(() => {
    refreshSettings();
    const onFocus = () => document.visibilityState === "visible" && refreshSettings();
    const timer = setInterval(refreshSettings, 60000);
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("focus", onFocus);
    };
  }, [refreshSettings]);

  // Admins see the countdown like everyone else, and can opt in to previewing the full site
  // for this browser tab. A drop-password holder always sees the site.
  const [adminPreview, setAdminPreviewState] = useState(() => {
    try { return sessionStorage.getItem(PREVIEW_KEY) === "1"; } catch { return false; }
  });
  const setAdminPreview = useCallback((on) => {
    try { on ? sessionStorage.setItem(PREVIEW_KEY, "1") : sessionStorage.removeItem(PREVIEW_KEY); } catch { /* per-tab only */ }
    setAdminPreviewState(on);
  }, []);

  const isAdmin = settings?.access === "admin";
  const dropLive = !!settings?.drop_mode;
  const siteLocked = dropLive && !(settings?.access === "unlocked" || (isAdmin && adminPreview));

  const flying = useRef(null);
  const closePanels = useCallback(() => {
    clearTimeout(flying.current);
    setCartOpen(false);
    setMenuOpen(false);
    setSearchOpen(false);
  }, []);

  const addToCart = useCallback((item, flyRect = null) => {
    setCart((prev) => {
      const idx = prev.findIndex((l) => l.product_id === item.product_id && l.size === item.size && l.color === item.color);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], price: item.price, compare_at: item.compare_at || null, qty: Math.max(next[idx].qty, Math.min(lineLimit(next[idx]), next[idx].qty + item.qty)) };
        return next;
      }
      return [...prev, item];
    });
    if (flyRect) {
      window.dispatchEvent(new CustomEvent("morro:fly", { detail: { rect: flyRect, img: item.image } }));
      clearTimeout(flying.current);
      flying.current = setTimeout(() => setCartOpen(true), 750);
    } else {
      setCartOpen(true);
    }
  }, []);

  const updateQty = useCallback((index, delta) => {
    setCart((prev) =>
      prev
        .map((l, i) => (i !== index || (delta > 0 && l.qty >= lineLimit(l)) ? l : { ...l, qty: l.qty + delta }))
        .filter((l) => l.qty > 0)
    );
  }, []);

  const removeLine = useCallback((index) => {
    setCart((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const clearCart = useCallback(() => setCart([]), []);

  const cartCount = cart.reduce((sum, l) => sum + l.qty, 0);
  const subtotal = cart.reduce((sum, l) => sum + l.price * l.qty, 0);
  const savings = cart.reduce((sum, l) => sum + (l.compare_at ? l.compare_at - l.price : 0) * l.qty, 0);

  return (
    <StoreContext.Provider
      value={{
        cart, addToCart, updateQty, removeLine, clearCart, cartCount, subtotal, savings, sale, saleKey,
        cartOpen, setCartOpen, menuOpen, setMenuOpen,
        searchOpen, setSearchOpen, closePanels, regionOpen, setRegionOpen, region, setRegion,
        settings, setSettings, refreshSettings, siteLocked, dropLive, isAdmin, adminPreview, setAdminPreview,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  return useContext(StoreContext);
}
