import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useScroll, useTransform, useMotionValueEvent } from "framer-motion";
import { BecomingHeadline, DrawRule, useReducedMotion } from "./Star";
import { srcSet } from "@/lib/img";

const LOOKS = Array.from({ length: 14 }, (_, i) => i + 1).map((n) => `/brand/lookbook-${String(n).padStart(2, "0")}.jpg`);

function useDesktop() {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    setDesktop(mq.matches);
    const fn = (e) => setDesktop(e.matches);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);
  return desktop;
}

export function LookbookStrip() {
  const reduced = useReducedMotion();
  const desktop = useDesktop();
  return (
    <section data-testid="lookbook-strip-section">
      {desktop && !reduced ? <PinnedStrip /> : <SwipeStrip />}
    </section>
  );
}

const count = (n) => `${String(n).padStart(2, "0")} / ${LOOKS.length}`;

/* Desktop: the row slides sideways as you scroll. Its own component so the scroll position is
   always measured against this section, not the whole page. */
function PinnedStrip() {
  const wrapRef = useRef(null);
  const { scrollYProgress } = useScroll({ target: wrapRef, offset: ["start start", "end end"] });
  const x = useTransform(scrollYProgress, (v) => `calc(${-v * 100}% + ${v * 100}vw)`); // first look to last
  const progressW = useTransform(scrollYProgress, [0, 1], ["0%", "100%"]);
  const [current, setCurrent] = useState(1);
  useMotionValueEvent(scrollYProgress, "change", (v) => setCurrent(Math.min(LOOKS.length, Math.max(1, Math.round(v * (LOOKS.length - 1)) + 1))));

  return (
    <div ref={wrapRef} style={{ height: "420vh", position: "relative" }}>
      <div className="sticky top-0 flex flex-col justify-center" style={{ height: "100vh", overflow: "hidden" }}>
        <div className="flex items-baseline justify-between px-[40px] mb-[15px]">
          <h2><BecomingHeadline nowrap style={{ fontSize: "min(32px, 8vw)" }}>LOOKBOOK</BecomingHeadline></h2>
          <span className="t-mono-sm" data-testid="look-counter">{count(current)}</span>
        </div>
        <div className="px-[40px] mb-[25px]">
          <div style={{ height: 1, background: "var(--hairline)", position: "relative" }}>
            <motion.div style={{ position: "absolute", left: 0, top: 0, height: 1, background: "var(--ink)", width: progressW }} />
          </div>
        </div>
        <motion.div className="flex w-max px-[40px]" style={{ x, gap: 15, willChange: "transform" }} data-cursor="DRAG ← →">
          {LOOKS.map((src, i) => {
            const active = current === i + 1;
            return (
              <Link key={i} to="/lookbook" data-testid={`strip-look-${i + 1}`} className="shrink-0" style={{ width: "32vw" }}>
                <motion.div
                  style={{ aspectRatio: "4/5", background: "var(--flatlay)", overflow: "hidden" }}
                  animate={{ scale: active ? 1 : 0.94, opacity: active ? 1 : 0.7 }}
                  transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                >
                  <motion.img src={src} srcSet={srcSet(src)} sizes="(min-width: 768px) 32vw, 280px" alt={`Look ${i + 1}`} className="w-full h-full object-cover" loading="lazy" />
                </motion.div>
                <p className="t-mono-xs mt-[10px]" style={{ color: "var(--muted)" }}>LOOK {String(i + 1).padStart(2, "0")}</p>
              </Link>
            );
          })}
        </motion.div>
      </div>
    </div>
  );
}

/* Phones: swipe through. */
function SwipeStrip() {
  const [current, setCurrent] = useState(1);
  const onScroll = (e) => {
    const { scrollLeft, scrollWidth, clientWidth } = e.target;
    const [a, b] = e.target.children;
    const at = Math.round(scrollLeft / (b.offsetLeft - a.offsetLeft)) + 1;
    setCurrent(scrollLeft + clientWidth >= scrollWidth - 2 ? LOOKS.length : Math.min(LOOKS.length, Math.max(1, at)));
  };

  return (
    <div className="py-[60px]">
      <div className="flex items-baseline justify-between px-[20px] mb-[15px]">
        <h2><BecomingHeadline nowrap style={{ fontSize: "min(32px, 8vw)" }}>LOOKBOOK</BecomingHeadline></h2>
        <span className="t-mono-sm" data-testid="look-counter">{count(current)}</span>
      </div>
      <div className="px-[20px] mb-[25px]"><DrawRule /></div>
      <div
        className="scroll-row px-[20px]"
        style={{ scrollSnapType: "x mandatory" }}
        onScroll={onScroll}
        data-lenis-prevent
        data-cursor="DRAG ← →"
      >
        {LOOKS.map((src, i) => (
          <Link key={i} to="/lookbook" data-testid={`strip-look-${i + 1}`} className="shrink-0" style={{ width: 280, scrollSnapAlign: "center" }}>
            <div style={{ aspectRatio: "4/5", background: "var(--flatlay)", overflow: "hidden" }}>
              <img src={src} srcSet={srcSet(src)} sizes="(min-width: 768px) 32vw, 280px" alt={`Look ${i + 1}`} className="w-full h-full object-cover" loading="lazy" />
            </div>
            <p className="t-mono-xs mt-[10px]" style={{ color: "var(--muted)" }}>LOOK {String(i + 1).padStart(2, "0")}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
