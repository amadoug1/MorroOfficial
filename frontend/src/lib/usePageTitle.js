import { useEffect } from "react";

const BASE = "MORRO OFFICIAL";

/** Sets the browser tab title, e.g. "Shop — MORRO". Pass nothing for the home page. */
export function usePageTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} — ${BASE}` : `${BASE} — The Art of Becoming`;
  }, [title]);
}
