import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useStore } from "@/lib/store";
import { srcSet } from "@/lib/img";
import { useScrollLock } from "@/lib/useScrollLock";
import { EASE, Star, useReducedMotion } from "./Star";
import {
  EMAIL_CONSENT, SMS_CONSENT, errorText, formatPhone, listState, setListState,
  subscribe, validEmail, validUsPhone,
} from "@/lib/consent";

// Pages where a signup prompt would get in the way.
const QUIET_PATHS = ["/checkout", "/admin", "/account", "/payment", "/privacy", "/sms-terms", "/unsubscribe", "/returns", "/shipping"];
const SNOOZE_DAYS = 14;
const SHOWN_KEY = "morro_ic_shown";
const START_KEY = "morro_ic_start";

function shouldOffer(isAdmin) {
  const s = listState();
  if (s.email || s.bought) return false;
  if (s.dismissed && Date.now() - s.dismissed < SNOOZE_DAYS * 864e5) return false;
  try {
    if (sessionStorage.getItem(SHOWN_KEY)) return false;
  } catch { /* storage unavailable */ }
  return !isAdmin;
}

export function InnerCircle() {
  const { settings, isAdmin, cartOpen, menuOpen, searchOpen } = useStore();
  const { pathname, search } = useLocation();
  const cfg = settings?.popup || {};
  const forced = new URLSearchParams(search).get("popup") === "1"; // Studio preview link
  const [open, setOpen] = useState(false);
  const [want, setWant] = useState(false);

  const quiet = QUIET_PATHS.some((p) => pathname.startsWith(p));

  // Decide when to ask: after N seconds on the site, halfway down a page, or when the
  // cursor heads for the browser bar on desktop — whichever comes first. Once per visit.
  useEffect(() => {
    if (forced) { setWant(true); return; }
    if (!cfg.enabled || quiet || !shouldOffer(isAdmin)) return;
    let start;
    try {
      start = Number(sessionStorage.getItem(START_KEY)) || Date.now();
      sessionStorage.setItem(START_KEY, String(start));
    } catch { start = Date.now(); }
    const delay = Math.max(4, Number(cfg.delay_seconds) || 12) * 1000;
    const fire = () => setWant(true);
    const timer = setTimeout(fire, Math.max(0, start + delay - Date.now()));
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (max > 400 && window.scrollY / max > 0.5 && Date.now() - start > 4000) fire();
    };
    const onLeave = (e) => { if (e.clientY <= 0 && Date.now() - start > 4000) fire(); };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("mouseout", onLeave);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("mouseout", onLeave);
    };
  }, [cfg.enabled, cfg.delay_seconds, quiet, isAdmin, forced]);

  // Someone filling in a field is left alone, with a few seconds after to finish sending it.
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    let done;
    const inField = (e) => e.target.matches?.("input:not([type=checkbox]), textarea, select");
    const enter = (e) => { if (inField(e)) { clearTimeout(done); setTyping(true); } };
    const leave = (e) => { if (inField(e)) { clearTimeout(done); done = setTimeout(() => setTyping(false), 4000); } };
    document.addEventListener("focusin", enter);
    document.addEventListener("focusout", leave);
    return () => {
      clearTimeout(done);
      document.removeEventListener("focusin", enter);
      document.removeEventListener("focusout", leave);
    };
  }, []);

  // Never interrupt the bag, menu or search; wait until they're closed. They may have joined
  // through another form while we waited, so check again before asking.
  useEffect(() => {
    if (want && !open && !cartOpen && !menuOpen && !searchOpen && (forced || (!quiet && !typing && shouldOffer(isAdmin)))) {
      setOpen(true);
      try { sessionStorage.setItem(SHOWN_KEY, "1"); } catch { /* storage unavailable */ }
    }
  }, [want, open, cartOpen, menuOpen, searchOpen, quiet, forced, typing, isAdmin]);

  const close = useCallback((subscribed) => {
    setOpen(false);
    setWant(false);
    if (!subscribed && !listState().email) setListState({ dismissed: Date.now() });
  }, []);

  return (
    <AnimatePresence>
      {open && <Sheet cfg={cfg} onClose={close} />}
    </AnimatePresence>
  );
}

function Sheet({ cfg, onClose }) {
  const reduced = useReducedMotion();
  const [step, setStep] = useState("email");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [hp, setHp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [smsOn, setSmsOn] = useState(false);
  const dialogRef = useRef(null);
  const firstField = useRef(null);
  const lastFocus = useRef(null);
  const subscribedRef = useRef(false);

  useScrollLock(true);

  // Focus the field, close on Escape, keep Tab inside the sheet. On a touch screen the sheet
  // itself takes focus, so the keyboard doesn't jump up over it uninvited.
  useEffect(() => {
    lastFocus.current = document.activeElement;
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const t = setTimeout(() => (touch ? dialogRef : firstField).current?.focus({ preventScroll: true }), 350);
    const onKey = (e) => {
      if (e.key === "Escape") onClose(subscribedRef.current);
      if (e.key !== "Tab" || !dialogRef.current) return;
      const els = dialogRef.current.querySelectorAll("button, input:not([tabindex='-1']), a[href]");
      if (!els.length) return;
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
      lastFocus.current?.focus?.({ preventScroll: true });
    };
  }, [onClose]);

  useEffect(() => {
    if (step === "email") return;
    if (dialogRef.current) dialogRef.current.scrollTop = 0;
    setTimeout(() => firstField.current?.focus({ preventScroll: true }), 50);
  }, [step]);

  const submitEmail = async (e) => {
    e.preventDefault();
    setError("");
    if (!validEmail(email)) { setError("ENTER A VALID EMAIL ADDRESS"); return; }
    setBusy(true);
    try {
      await subscribe({ email, source: "popup", website: hp });
      subscribedRef.current = true;
      setStep("sms");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const submitPhone = async (e) => {
    e.preventDefault();
    setError("");
    if (!validUsPhone(phone)) { setError("ENTER A VALID US MOBILE NUMBER"); return; }
    setBusy(true);
    try {
      await subscribe({ email, phone, sms: true, source: "popup", website: hp });
      setSmsOn(true);
      setStep("done");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const img = cfg.image || "/brand/hoodie-02-front.jpg";
  const fade = reduced ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } } : null;

  return (
    <motion.div
      className="fixed inset-0 z-[120] flex items-end md:items-center justify-center md:p-[24px]"
      style={{ background: "rgba(10,10,10,0.55)" }}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(subscribedRef.current); }}
      data-testid="inner-circle"
      data-lenis-prevent
    >
      <motion.div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ic-title"
        className="ic-sheet relative w-full md:max-w-[820px] grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] overflow-y-auto sheet-max outline-none"
        style={{ background: "var(--paper)", color: "var(--ink)", paddingBottom: "env(safe-area-inset-bottom)" }}
        {...(fade || {
          initial: { y: 40, opacity: 0 },
          animate: { y: 0, opacity: 1 },
          exit: { y: 30, opacity: 0 },
        })}
        transition={{ duration: 0.5, ease: EASE }}
      >
        <div className="ic-photo relative hidden md:block" style={{ background: "var(--black)", minHeight: 520 }}>
          <img src={img} srcSet={srcSet(img)} sizes="400px" alt="" className="absolute inset-0 w-full h-full object-cover" />
          <span className="t-mono-xs absolute left-[16px] bottom-[16px] flex items-center gap-[8px] px-[10px] py-[7px]" style={{ color: "#fff", background: "rgba(10,10,10,0.72)" }}>
            <Star size={12} /> MORRO · THE ART OF BECOMING
          </span>
        </div>

        <div className="flex flex-col px-[24px] md:px-[40px] pt-[22px] pb-[28px] md:py-[36px]">
          <div className="flex items-center justify-between mb-[22px] md:mb-[34px]">
            <span className="t-mono-xs" style={{ color: "var(--muted)" }} data-testid="ic-step">
              {step === "email" ? "STEP 1 / 2" : step === "sms" ? "STEP 2 / 2" : "WELCOME"}
            </span>
            <button aria-label="Close" data-testid="ic-close" onClick={() => onClose(subscribedRef.current)} className="tap p-[6px] -m-[6px]">
              <X size={18} strokeWidth={1.25} />
            </button>
          </div>

          {/* Hidden from people; bots that fill every field get quietly ignored. */}
          <input tabIndex={-1} autoComplete="off" aria-hidden value={hp} onChange={(e) => setHp(e.target.value)}
            style={{ position: "absolute", left: -9999, width: 1, height: 1, opacity: 0 }} name="website" />

          {step === "email" && (
            <form onSubmit={submitEmail} noValidate className="flex flex-col flex-1" data-testid="ic-email-form">
              <h2 id="ic-title" className="font-display" style={{ fontSize: "clamp(28px, min(9vw, max(34px, 5vw)), 48px)", lineHeight: 0.92, fontWeight: 800, letterSpacing: "-0.01em", overflowWrap: "anywhere" }}>
                {cfg.headline || "JOIN THE INNER CIRCLE"}
              </h2>
              <p className="t-body-copy mt-[16px] mb-[26px]" style={{ maxWidth: 360 }}>{cfg.body}</p>
              <label htmlFor="ic-email" className="sr-only">Email address</label>
              <input
                id="ic-email" ref={firstField} type="email" autoComplete="email" inputMode="email"
                value={email} onChange={(e) => { setEmail(e.target.value); setError(""); }}
                placeholder="EMAIL ADDRESS" data-testid="ic-email"
                className="t-mono-sm w-full outline-none px-[15px]"
                style={{ height: 54, border: "1px solid var(--ink)", background: "var(--paper)" }}
                aria-invalid={!!error} aria-describedby="ic-error"
              />
              <button type="submit" disabled={busy} className="btn-primary w-full mt-[10px]" style={{ height: 54 }} data-testid="ic-submit-email">
                {busy ? "ONE SECOND…" : `${cfg.button || "JOIN"} →`}
              </button>
              <button type="button" className="t-mono-xs mt-[2px] py-[14px] self-center" data-testid="ic-already"
                style={{ textWrap: "balance", color: "var(--muted)", textDecoration: "underline", textUnderlineOffset: 3 }}
                onClick={() => { setListState({ email: true }); onClose(true); }}>
                ALREADY ON THE LIST? DON'T SHOW THIS AGAIN
              </button>
              <p id="ic-error" role="alert" className="t-mono-xs min-h-[16px] text-center md:text-left">{error}</p>
              <p className="mt-auto pt-[18px]" style={{ fontSize: 11, lineHeight: 1.6, color: "var(--muted)" }}>
                {EMAIL_CONSENT} See our <Link to="/privacy" onClick={() => onClose(false)} style={{ textDecoration: "underline" }}>Privacy Policy</Link>.
              </p>
            </form>
          )}

          {step === "sms" && (
            <form onSubmit={submitPhone} noValidate className="flex flex-col flex-1" data-testid="ic-sms-form">
              <h2 id="ic-title" className="font-display" style={{ fontSize: "clamp(30px, 4.4vw, 42px)", lineHeight: 0.95, fontWeight: 800 }}>
                SIZES SELL OUT FAST.
              </h2>
              <p className="t-body-copy mt-[16px] mb-[26px]" style={{ maxWidth: 360 }}>
                Get a text when your size is back. Texts are only for restocks and news.
              </p>
              <label htmlFor="ic-phone" className="sr-only">Mobile number</label>
              <div className="flex" style={{ border: "1px solid var(--ink)", height: 54 }}>
                <span className="t-mono-sm flex items-center px-[14px]" style={{ borderRight: "1px solid var(--hairline)", color: "var(--muted)" }}>US +1</span>
                <input
                  id="ic-phone" ref={firstField} type="tel" autoComplete="tel-national" inputMode="tel"
                  value={phone} onChange={(e) => { setPhone(formatPhone(e.target.value)); setError(""); }}
                  placeholder="(215) 555-0134" data-testid="ic-phone"
                  className="t-mono-sm flex-1 min-w-0 outline-none px-[14px]" style={{ background: "transparent" }}
                  aria-invalid={!!error} aria-describedby="ic-error ic-sms-terms"
                />
              </div>
              <button type="submit" disabled={busy} className="btn-primary w-full mt-[10px]" style={{ height: 54 }} data-testid="ic-submit-phone">
                {busy ? "ONE SECOND…" : "TEXT ME →"}
              </button>
              <button type="button" className="t-mono-xs mt-[2px] py-[14px] self-center" style={{ color: "var(--muted)", textDecoration: "underline", textUnderlineOffset: 3 }}
                onClick={() => setStep("done")} data-testid="ic-skip-sms">
                NO THANKS, EMAIL ONLY
              </button>
              <p id="ic-error" role="alert" className="t-mono-xs min-h-[16px] text-center md:text-left">{error}</p>
              <p id="ic-sms-terms" className="mt-auto pt-[14px]" style={{ fontSize: 10.5, lineHeight: 1.6, color: "var(--muted)" }}>
                {SMS_CONSENT} See our <Link to="/sms-terms" onClick={() => onClose(true)} style={{ textDecoration: "underline" }}>SMS Terms</Link> and{" "}
                <Link to="/privacy" onClick={() => onClose(true)} style={{ textDecoration: "underline" }}>Privacy Policy</Link>.
              </p>
            </form>
          )}

          {step === "done" && (
            <div className="flex flex-col flex-1" data-testid="ic-done">
              <span className="mb-[18px]"><Star size={30} spinning spinDuration={12} /></span>
              <h2 id="ic-title" className="font-display" style={{ fontSize: "clamp(36px, 5vw, 52px)", lineHeight: 0.92, fontWeight: 800 }}>
                YOU'RE IN.
              </h2>
              <p className="t-body-copy mt-[16px]" style={{ maxWidth: 360 }}>
                News goes to <strong style={{ overflowWrap: "anywhere" }}>{email.trim().toLowerCase()}</strong>
                {smsOn ? <> and texts to <strong>{phone}</strong></> : null}. Watch for a welcome email — move it to your main inbox so our emails don't land in Promotions.
              </p>
              <button className="btn-secondary w-full mt-[28px]" style={{ height: 54 }} onClick={() => onClose(true)} data-testid="ic-done-close">
                KEEP BROWSING
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
