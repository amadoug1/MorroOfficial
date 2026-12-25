import { useEffect, useRef, useState } from "react";
import { motion, useInView } from "framer-motion";
import { srcSet } from "@/lib/img";

export const EASE = [0.16, 1, 0.3, 1];

export function useReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const fn = (e) => setReduced(e.matches);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);
  return reduced;
}

const STAR_PATH =
  "M367.8 52.2 L366.6 52.0 L362.7 53.1 L249.7 94.3 L244.2 95.8 L241.4 93.4 L182.2 25.5 L165.6 5.1 L164.1 4.0 L162.8 4.0 L161.3 5.7 L160.7 9.1 L148.2 120.0 L147.5 121.3 L146.2 122.3 L54.9 151.2 L24.7 159.7 L22.4 161.2 L22.4 163.3 L25.4 165.7 L134.8 229.0 L136.5 230.7 L136.7 233.0 L134.1 247.5 L134.1 251.9 L133.5 254.7 L133.1 274.0 L132.4 276.8 L132.4 291.3 L133.1 294.2 L133.1 299.5 L134.8 317.4 L139.7 341.4 L144.3 352.4 L150.1 368.4 L154.7 377.9 L160.3 387.1 L164.5 393.2 L166.9 395.6 L167.9 395.8 L168.6 394.9 L169.6 383.7 L174.9 356.3 L183.0 331.2 L186.2 323.1 L193.0 310.2 L204.9 292.3 L210.2 286.2 L231.0 266.2 L230.4 263.6 L203.6 221.1 L203.8 219.9 L205.3 220.1 L265.4 256.4 L267.8 257.5 L269.7 257.5 L270.8 256.8 L271.8 254.7 L286.3 209.9 L287.3 209.2 L289.2 212.2 L306.9 263.8 L310.5 273.0 L312.6 274.0 L352.8 283.8 L374.4 290.2 L376.1 290.2 L377.4 289.1 L377.6 288.1 L376.3 284.7 L318.3 176.9 L319.0 173.3 L357.4 80.3 L368.5 56.1 L368.9 53.5 Z";

export function Star({ size = 16, spinning = false, spinDuration = 10, className = "", style = {} }) {
  const reduced = useReducedMotion();
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 400 400"
      width={size}
      height={size}
      aria-hidden
      className={className}
      data-testid="star"
      style={{
        display: "inline-block",
        flexShrink: 0,
        animation: spinning && !reduced ? `starSpin ${spinDuration}s linear infinite` : "none",
        ...style,
      }}
    >
      <path fill="currentColor" d={STAR_PATH} />
    </svg>
  );
}

export function StarPatch({ size = 140, className = "" }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 400 400"
      width={size}
      height={size}
      aria-hidden
      className={className}
      data-testid="star-patch"
      style={{ display: "block" }}
    >
      <path fill="#1A1A1A" d={STAR_PATH} />
      <g transform="translate(200,200) scale(0.9) translate(-200,-200)">
        <path fill="none" stroke="#6B6B6B" strokeWidth={4} strokeDasharray="10 8" d={STAR_PATH} />
      </g>
    </svg>
  );
}

/* Largest font size, up to `max`, at which the longest word still fits across a phone. */
export function fitSize(text, max, pad = 40) {
  const longest = Math.max(1, ...String(text || "").split(/\s+/).map((w) => w.length));
  return `min(${max}, calc((100vw - ${pad}px) / ${(longest * 0.92).toFixed(2)}))`;
}

/* C1: "Becoming" headline — font-stretch grows 62% → 125% once in view.
   An invisible copy in the final style holds the space, so the page doesn't jump while it grows. */
export function BecomingHeadline({ as: Tag = "span", children, className = "", style = {}, delay = 0, playOnLoad = false, nowrap = false }) {
  const reduced = useReducedMotion();
  if (reduced) {
    return (
      <Tag className={`font-display ${className}`} style={style} data-testid="becoming-headline">
        {children}
      </Tag>
    );
  }
  const grown = { fontStretch: "125%", fontWeight: 800, letterSpacing: "-0.015em" };
  const cell = { gridArea: "1 / 1", minWidth: 0 };
  return (
    <span
      className={`font-display ${className}`}
      style={{ maxWidth: "100%", whiteSpace: nowrap ? "nowrap" : undefined, ...style, display: Tag === "span" ? "inline-grid" : "grid" }}
    >
      <span aria-hidden style={{ ...cell, ...grown, visibility: "hidden" }}>{children}</span>
      <motion.span
        data-testid="becoming-headline"
        style={cell}
        initial={{ fontStretch: "62%", fontWeight: 300, letterSpacing: "0.02em", opacity: 0 }}
        {...(playOnLoad ? { animate: { ...grown, opacity: 1 } } : { whileInView: { ...grown, opacity: 1 }, viewport: { once: true, amount: 0.3 } })}
        transition={{ duration: 1.6, delay, ease: EASE }}
      >
        {children}
      </motion.span>
    </span>
  );
}

/* C3: photo comes into focus on scroll-in */
export function FocusImage({ src, alt = "", className = "", style = {}, imgStyle = {}, eager = false, playOnLoad = false }) {
  const reduced = useReducedMotion();
  const from = reduced ? {} : { filter: "grayscale(1) blur(10px)", scale: 1.06, opacity: 0.4 };
  const to = { filter: "grayscale(0) blur(0px)", scale: 1, opacity: 1 };
  return (
    // The outer box clips the zoomed-in start state so it never pushes the page sideways.
    <div className={className} style={{ overflow: "hidden", ...style }}>
      <motion.div
        className="w-full h-full"
        initial={from}
        whileInView={playOnLoad ? undefined : to}
        animate={playOnLoad ? to : undefined}
        viewport={playOnLoad ? undefined : { once: true, amount: 0.2 }}
        transition={{ duration: 1.4, ease: EASE }}
      >
        <img src={src} srcSet={srcSet(src)} sizes="(min-width: 768px) 50vw, 100vw" alt={alt} loading={eager ? "eager" : "lazy"} className="w-full h-full object-cover" style={imgStyle} />
      </motion.div>
    </div>
  );
}

/* Content wipes into view. The outer box is what gets watched: a box clipped to nothing never
   counts as "in view" in Chrome, so watching the clipped layer itself would keep it hidden. */
export function Wipe({ from = "up", duration = 1.1, delay = 0, margin = "-80px", amount, className = "", innerClassName = "", style, children, ...rest }) {
  const reduced = useReducedMotion();
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin, ...(amount ? { amount } : {}) });
  const hidden = from === "up" ? "inset(100% 0% 0% 0%)" : "inset(0% 100% 0% 0%)";
  return (
    <div ref={ref} className={className} style={style} {...rest}>
      <motion.div
        className={innerClassName}
        initial={reduced ? false : { clipPath: hidden }}
        animate={reduced || inView ? { clipPath: "inset(0% 0% 0% 0%)" } : undefined}
        transition={{ duration: reduced ? 0 : duration, delay: reduced ? 0 : delay, ease: EASE }}
      >
        {children}
      </motion.div>
    </div>
  );
}

/* C9: section rule draws left to right */
export function DrawRule({ style = {} }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      aria-hidden
      style={{ height: 1, background: "var(--ink)", transformOrigin: "left", ...style }}
      initial={reduced ? {} : { scaleX: 0 }}
      whileInView={{ scaleX: 1 }}
      viewport={{ once: true, amount: 0.5 }}
      transition={{ duration: 1, ease: EASE }}
    />
  );
}
