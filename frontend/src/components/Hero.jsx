import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { Star, BecomingHeadline, fitSize, EASE, useReducedMotion } from "./Star";
import { srcSet } from "@/lib/img";
import { useStore } from "@/lib/store";
import { CONTENT_DEFAULTS } from "@/studio/Content";

export function Hero({ product }) {
  const reduced = useReducedMotion();
  const { settings } = useStore();
  const c = { ...CONTENT_DEFAULTS, ...Object.fromEntries(Object.entries(settings?.content || {}).filter(([, v]) => v)) };

  return (
    <section className="flex flex-col-reverse md:flex-row relative" data-testid="hero-section">
      <div className="flex-1 flex flex-col px-[20px] md:px-[50px] py-[50px] md:py-[60px]" style={{ background: "var(--studio)" }}>
        <div className="my-auto">
          <p className="t-mono-sm mb-[20px]" data-testid="hero-tag">{c.hero_tag}</p>
          <h1 data-testid="hero-title">
            <BecomingHeadline playOnLoad delay={0.2} style={{ fontSize: fitSize(c.hero_title, "clamp(64px, 8vw, 116px)"), lineHeight: 0.95 }}>
              {c.hero_title}
            </BecomingHeadline>
          </h1>
          <p className="t-body-copy mt-[20px] mb-[30px]">
            {c.hero_body}
          </p>
          <div className="flex flex-wrap" style={{ gap: 10 }}>
            <Link to={product ? `/product/${product.slug}` : "/shop"} data-testid="hero-shop-cta" className="btn-primary">
              <span className="btn-star"><Star size={16} /></span>
              {c.hero_button}
            </Link>
            <Link to="/lookbook" data-testid="hero-lookbook-cta" className="btn-secondary">
              VIEW LOOKBOOK
            </Link>
          </div>
        </div>
        <p className="t-mono-xs mt-[50px] hidden md:block" style={{ color: "var(--muted)" }}>
          {c.hero_footnote}
        </p>
      </div>
      <div className="hero-photo md:flex-1 overflow-hidden" style={{ background: "var(--flatlay)" }}>
        <motion.img
          src={c.hero_image} srcSet={srcSet(c.hero_image)} sizes="(min-width: 768px) 50vw, 100vw"
          alt={c.hero_title}
          className="w-full h-full object-cover"
          style={{ objectPosition: "center 30%" }}
          initial={reduced ? {} : { filter: "grayscale(1) blur(10px)", scale: 1.06, opacity: 0.4 }}
          animate={{ filter: "grayscale(0) blur(0px)", scale: 1, opacity: 1 }}
          transition={{ duration: 1.4, ease: EASE }}
        />
      </div>
    </section>
  );
}
