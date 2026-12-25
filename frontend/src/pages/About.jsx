import { motion } from "framer-motion";
import { BecomingHeadline, FocusImage, fitSize } from "../components/Star";
import { usePageTitle } from "@/lib/usePageTitle";
import { useStore } from "@/lib/store";
import { CONTENT_DEFAULTS } from "@/studio/Content";

export default function About() {
  usePageTitle("About");
  const { settings } = useStore();
  const c = { ...CONTENT_DEFAULTS, ...Object.fromEntries(Object.entries(settings?.content || {}).filter(([, v]) => v)) };
  return (
    <div data-testid="about-page">
      <motion.div
        className="px-[20px] md:px-[40px] py-[60px] max-w-[760px]"
        initial={{ opacity: 0, y: 15 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={{ duration: 0.8 }}
      >
        <p className="t-mono-sm mb-[20px]" style={{ color: "var(--muted)" }}>THE BRAND</p>
        <h1 className="mb-[30px]">
          <BecomingHeadline style={{ fontSize: fitSize(c.about_headline, "clamp(40px, 6vw, 72px)"), lineHeight: 0.95, display: "block" }}>
            {c.about_headline}
          </BecomingHeadline>
        </h1>
        <p className="t-body-copy-lg mb-[30px]">
          {c.brand_paragraph}
        </p>
        <p className="t-mono-sm" style={{ color: "var(--ink)", borderLeft: "2px solid var(--ink)", paddingLeft: 14 }}>
          {c.about_quote}
        </p>
      </motion.div>
      <FocusImage
        src={c.about_image}
        alt="MORRO — The art of becoming"
        style={{ height: "80vh", background: "var(--flatlay)" }}
      />
    </div>
  );
}
