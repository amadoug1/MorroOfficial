import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import { motion } from "framer-motion";
import { useStore } from "../lib/store";
import { Wordmark } from "./Logo";
import { Star, EASE, useReducedMotion } from "./Star";
import { AnnouncementBar } from "./AnnouncementBar";
import { Scramble } from "./Experience";

function MenuIcon() {
  return (
    <span className="flex flex-col justify-center" style={{ gap: 5, width: 18 }}>
      <span style={{ height: 1, background: "currentColor", display: "block" }} />
      <span style={{ height: 1, background: "currentColor", display: "block" }} />
    </span>
  );
}

export function Header() {
  const { cartCount, setCartOpen, setMenuOpen, setSearchOpen } = useStore();
  const reduced = useReducedMotion();
  const [starPop, setStarPop] = useState(false);
  const prevCount = useRef(cartCount);

  useEffect(() => {
    if (cartCount > prevCount.current) {
      setStarPop(true);
      const t = setTimeout(() => setStarPop(false), 700);
      prevCount.current = cartCount;
      return () => clearTimeout(t);
    }
    prevCount.current = cartCount;
  }, [cartCount]);

  return (
    <>
      <AnnouncementBar />
      <header
        data-testid="header"
        className="bg-white"
        style={{ height: 64, borderBottom: "1px solid var(--ink)", color: "var(--ink)" }}
      >
        <div className="h-full px-[20px] md:px-[40px] grid grid-cols-[1fr_auto_1fr] md:grid-cols-3 items-center gap-[8px]">
          <div className="flex items-center">
            <button
              data-testid="menu-open-button"
              className="tap t-mono-sm flex items-center"
              style={{ gap: 10, height: 44 }}
              onClick={() => setMenuOpen(true)}
              aria-label="Open menu"
            >
              <MenuIcon />
              <span className="hidden md:inline"><Scramble text="MENU" /></span>
            </button>
          </div>
          <Link to="/" data-testid="header-logo" aria-label="MORRO home" className="flex items-center justify-center" style={{ height: 44 }}>
            <Wordmark />
          </Link>
          <div className="flex items-center justify-end gap-[14px] md:gap-[20px]">
            <button data-testid="search-open-button" className="tap flex items-center" style={{ height: 44 }} onClick={() => setSearchOpen(true)} aria-label="Search">
              <Search size={16} strokeWidth={1} />
            </button>
            <button data-testid="nav-bag-button" className="tap t-mono-sm flex items-center whitespace-nowrap" style={{ gap: 6, height: 44 }} onClick={() => setCartOpen(true)}>
              {cartCount > 0 && (
                <motion.span
                  key={starPop ? "pop" : "idle"}
                  initial={starPop && !reduced ? { scale: 0, rotate: 0 } : false}
                  animate={starPop && !reduced ? { scale: [0, 1.3, 1], rotate: 180 } : {}}
                  transition={{ duration: 0.6, ease: EASE }}
                  className="hidden min-[480px]:inline-flex"
                  data-testid="bag-star"
                >
                  <Star size={14} />
                </motion.span>
              )}
              <Scramble text={`BAG (${cartCount})`} />
            </button>
          </div>
        </div>
      </header>
    </>
  );
}
