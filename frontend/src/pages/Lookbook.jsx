import { Link } from "react-router-dom";
import { BecomingHeadline, DrawRule, Wipe } from "../components/Star";
import { TypeText } from "../components/Experience";
import { srcSet } from "@/lib/img";
import { usePageTitle } from "@/lib/usePageTitle";

const LOOKS = Array.from({ length: 14 }, (_, i) => i + 1).map((n) => ({
  img: `/brand/lookbook-${String(n).padStart(2, "0")}.jpg`,
  caption: `LOOK ${String(n).padStart(2, "0")}`,
  link: "/product/mxxvi-hoodie",
}));

export default function Lookbook() {
  usePageTitle("Lookbook");
  return (
    <div data-testid="lookbook-page">
      <div className="px-[20px] md:px-[40px] pt-[40px] pb-[30px]">
        <div className="flex items-baseline justify-between mb-[15px]">
          <h1>
            <BecomingHeadline nowrap style={{ fontSize: "min(32px, 8vw)" }}>LOOKBOOK</BecomingHeadline>
          </h1>
          <span className="t-mono-xs" style={{ color: "var(--muted)" }}>14 LOOKS</span>
        </div>
        <DrawRule />
      </div>
      {LOOKS.map((look, i) => (
        <Wipe key={i} className="mb-[5px]">
          <Link to={look.link} data-testid={`look-${i + 1}`} data-cursor="VIEW">
            <div className="overflow-hidden" style={{ background: "var(--flatlay)" }}>
              <img src={look.img} srcSet={srcSet(look.img)} sizes="(min-width: 768px) 60vw, 100vw" alt={look.caption} className="look-photo w-full block object-cover" style={{ aspectRatio: "1320 / 1932" }} loading="lazy" />
            </div>
            <p className="t-mono-xs px-[20px] md:px-[40px] py-[15px]" style={{ color: "var(--muted)" }}>
              <TypeText text={look.caption} />
            </p>
          </Link>
        </Wipe>
      ))}
    </div>
  );
}
