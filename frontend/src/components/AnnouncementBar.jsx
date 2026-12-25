import { Link } from "react-router-dom";
import { useStore } from "../lib/store";
import { SaleBar } from "./Sale";

export function AnnouncementBar() {
  const { settings, sale } = useStore();
  if (sale) return <SaleBar sale={sale} />;
  const text = settings?.announcement_text || "MORRO ARCHIVE HOODIE — AVAILABLE NOW";
  return (
    <div
      data-testid="announcement-bar"
      className="t-mono-sm text-center text-white"
      style={{
        background: "var(--black)", minHeight: 36, display: "flex", alignItems: "center", justifyContent: "center", padding: "6px 12px", lineHeight: 1.4,
        // Shrinks a little so a longer message still fits on one line on a phone.
        fontSize: `clamp(9px, calc((100vw - 26px) / ${(text.length * 0.71).toFixed(1)}), 11px)`,
      }}
    >
      <Link to="/shop" data-testid="announcement-link" className="tap text-white no-underline" style={{ textWrap: "balance" }}>{text}</Link>
    </div>
  );
}
