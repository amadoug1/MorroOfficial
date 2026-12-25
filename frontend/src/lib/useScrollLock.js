import { useEffect } from "react";

let locks = 0;

/** Holds the page still while a drawer, popup or viewer is open. Safe to nest. */
export function useScrollLock(active) {
  useEffect(() => {
    if (!active) return undefined;
    locks += 1;
    document.documentElement.classList.add("scroll-locked");
    window.__lenis?.stop?.();
    return () => {
      locks -= 1;
      if (locks > 0) return;
      document.documentElement.classList.remove("scroll-locked");
      window.__lenis?.start?.();
    };
  }, [active]);
}
