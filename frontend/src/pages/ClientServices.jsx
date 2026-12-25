import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Minus } from "lucide-react";
import { api } from "../lib/store";
import { usePageTitle } from "@/lib/usePageTitle";

import { CONTACT_EMAIL } from "../lib/policies";

const FAQS = [
  ["DO YOU ACCEPT RETURNS?", "No. MORRO OFFICIAL does not accept returns."],
  ["DO YOU OFFER REFUNDS?", "No returns or refunds. All sales are final, so please check your size before you order."],
  ["HOW DOES THE HOODIE FIT?", "The MORRO Archive Hoodie has a slightly oversized fit with a cropped feel. For reference, our models Dawda (6'2\") and Shahaad (5'8\") both wear size L."],
  ["WHAT ARE THE SHIPPING OPTIONS?", "Standard (5–7 business days), Priority (3–5) or Express (1–3), all by USPS. You pay the exact USPS price to your address, shown at checkout. Tracking is emailed when your order ships."],
  ["NEED HELP WITH AN ORDER?", `Email ${CONTACT_EMAIL} or use the contact form with your order number, and we'll get back to you.`],
  ["HAVE ANOTHER QUESTION?", `Send us a message with the contact form or email ${CONTACT_EMAIL}.`],
];

export default function ClientServices() {
  usePageTitle("Client Services");
  const [open, setOpen] = useState(-1);
  const [form, setForm] = useState({ name: "", email: "", subject: "General", message: "" });
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard?.writeText(CONTACT_EMAIL).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); });

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    try {
      await api.post("/contact", form);
      setSent(true);
    } catch {
      setError("SOMETHING WENT WRONG — TRY AGAIN");
    }
  };

  const field = { border: "1px solid var(--ink)", height: 52, padding: "0 15px" };

  return (
    <div className="px-[20px] md:px-[40px] pt-[40px] pb-[80px]" data-testid="client-services-page">
      <div className="pb-[15px] mb-[40px]" style={{ borderBottom: "1px solid var(--ink)" }}>
        <h1 className="font-display" style={{ fontSize: "min(32px, 8.4vw)", lineHeight: 1.1 }}>CLIENT SERVICES</h1>
      </div>
      <div className="grid md:grid-cols-2 gap-[50px]">
        <div>
          <p className="t-mono-sm mb-[12px]" style={{ color: "var(--muted)" }}>CONTACT US</p>
          <div className="flex flex-wrap items-center gap-x-[14px] gap-y-[10px] mb-[25px]" data-testid="contact-email-line">
            <a href={`mailto:${CONTACT_EMAIL}`} className="tap t-mono-sm" style={{ textDecoration: "underline", textUnderlineOffset: 3 }}>{CONTACT_EMAIL}</a>
            <button type="button" onClick={copy} className="tap t-mono-xs px-[12px] py-[9px]" style={{ border: "1px solid var(--ink)" }} data-testid="copy-email">
              {copied ? "COPIED" : "COPY EMAIL"}
            </button>
          </div>
          {sent ? (
            <p className="t-mono-sm" data-testid="contact-success">THANK YOU — WE WILL REPLY WITHIN 24 HOURS.</p>
          ) : (
            <form onSubmit={submit} className="flex flex-col gap-[15px]" data-testid="contact-form">
              <input data-testid="contact-name" required autoComplete="name" placeholder="NAME" className="t-mono-sm bg-transparent outline-none w-full" style={field}
                value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <input data-testid="contact-email" required type="email" autoComplete="email" placeholder="EMAIL ADDRESS" className="t-mono-sm bg-transparent outline-none w-full" style={field}
                value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              <textarea data-testid="contact-message" required placeholder="MESSAGE" className="t-mono-sm bg-transparent outline-none w-full" style={{ ...field, height: 140, padding: 15, lineHeight: 1.5 }}
                value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
              {error && <p className="t-mono-xs" data-testid="contact-error">{error}</p>}
              <button data-testid="contact-submit" type="submit" className="btn-primary">
                SEND
              </button>
            </form>
          )}
        </div>
        <div>
          <p className="t-mono-sm mb-[25px]" style={{ color: "var(--muted)" }}>FREQUENTLY ASKED</p>
          <p className="t-mono-sm mb-[18px] py-[12px] px-[14px]" style={{ background: "var(--ink)", color: "white" }} data-testid="no-returns-note">
            ALL SALES ARE FINAL. NO RETURNS OR REFUNDS.
          </p>
          <div>
            {FAQS.map(([q, a], i) => (
              <div key={i} style={{ borderTop: "1px solid var(--hairline)" }} data-testid={`faq-${i}`}>
                <button className="w-full flex items-center justify-between gap-[14px] py-[15px]" onClick={() => setOpen(open === i ? -1 : i)} data-testid={`faq-toggle-${i}`}>
                  <span className="t-mono-sm text-left">{q}</span>
                  {open === i ? <Minus size={14} strokeWidth={1} /> : <Plus size={14} strokeWidth={1} />}
                </button>
                <AnimatePresence>
                  {open === i && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="overflow-hidden">
                      <p className="t-body-copy pb-[20px]" style={{ color: "var(--muted)" }}>{a}</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
