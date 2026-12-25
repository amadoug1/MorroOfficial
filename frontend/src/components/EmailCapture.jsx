import { useState } from "react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { EMAIL_CONSENT, SMS_CONSENT, errorText, formatPhone, subscribe, validEmail, validUsPhone } from "@/lib/consent";
import { Star, EASE, useReducedMotion } from "./Star";

function StarBurst({ show }) {
  const reduced = useReducedMotion();
  if (!show || reduced) return null;
  return (
    <span className="absolute inset-0 pointer-events-none" data-testid="star-burst">
      {[...Array(6)].map((_, i) => {
        const angle = (i / 6) * Math.PI * 2;
        const dist = 30 + (i % 3) * 15;
        return (
          <motion.span
            key={i}
            className="absolute"
            style={{ left: "50%", top: "50%", color: "var(--ink)" }}
            initial={{ x: 0, y: 0, scale: 0, opacity: 1, rotate: 0 }}
            animate={{ x: Math.cos(angle) * dist, y: Math.sin(angle) * dist, scale: [0, 1, 0.6], opacity: [1, 1, 0], rotate: 180 }}
            transition={{ duration: 0.7, ease: EASE }}
          >
            <Star size={12} />
          </motion.span>
        );
      })}
    </span>
  );
}

export function EmailCapture({
  tag = "",
  source = "other",
  dark = false,
  buttonLabel = "JOIN",
  successText = "THANK YOU",
  successButton = "YOU'RE IN",
  showSms = true,
  smsLabel = "ALSO TEXT ME RESTOCKS",
  big = false,
  compact = false,
}) {
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [sms, setSms] = useState(false);
  const [hp, setHp] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [burst, setBurst] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (!validEmail(email)) {
      setError("ENTER A VALID EMAIL ADDRESS");
      return;
    }
    if (sms && !validUsPhone(phone)) {
      setError("ENTER A VALID US MOBILE NUMBER");
      return;
    }
    setBusy(true);
    try {
      await subscribe({ email, phone, sms, source, tag, website: hp });
      setDone(true);
      setBurst(true);
      setTimeout(() => setBurst(false), 800);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const border = dark ? "#5A5A5A" : "var(--ink)";
  const textColor = dark ? "var(--paper)" : "var(--ink)";
  const fine = { fontSize: 10.5, lineHeight: 1.6, color: dark ? "var(--muted-dark)" : "var(--muted)" };
  const linkStyle = { textDecoration: "underline", textUnderlineOffset: 2 };
  const h = compact ? 46 : big ? 56 : 52;

  return (
    <div className="w-full">
      <form onSubmit={submit} noValidate data-testid={`email-capture-${tag || source}`}>
        <input tabIndex={-1} autoComplete="off" aria-hidden value={hp} onChange={(e) => setHp(e.target.value)}
          name="website" style={{ position: "absolute", left: -9999, width: 1, height: 1, opacity: 0 }} />
        <div className="flex" style={{ gap: 0 }}>
          <span className={`u-input ${dark ? "u-input-dark" : ""} flex-1 min-w-0`}>
            <input
              data-testid={`email-input-${tag || source}`}
              type="email"
              autoComplete="email"
              inputMode="email"
              aria-label="Email address"
              value={email}
              onChange={(e) => { setEmail(e.target.value); setError(""); }}
              placeholder="EMAIL ADDRESS"
              className="t-mono-sm w-full outline-none px-[15px]"
              disabled={done}
              style={{
                height: h,
                border: `1px solid ${border}`,
                borderRight: "none",
                background: dark ? "transparent" : "var(--paper)",
                color: textColor,
              }}
            />
          </span>
          <span className="relative shrink-0">
            <button
              type="submit"
              data-testid={`email-submit-${tag || source}`}
              className="font-display"
              disabled={done || busy}
              style={{
                height: h,
                padding: compact ? "0 18px" : "0 clamp(18px, 6vw, 28px)",
                fontWeight: 700,
                fontSize: 13,
                textTransform: "uppercase",
                background: dark ? "var(--paper)" : "var(--ink)",
                color: dark ? "var(--black)" : "var(--paper)",
                border: `1px solid ${dark ? "var(--paper)" : "var(--ink)"}`,
              }}
            >
              {done ? successButton : busy ? "…" : buttonLabel}
            </button>
            <StarBurst show={burst} />
          </span>
        </div>
        {showSms && !done && (
          <label className="t-mono-xs flex items-center mt-[8px] py-[8px] cursor-pointer" style={{ gap: 10, color: dark ? "var(--muted-dark)" : "var(--muted)" }}>
            <input
              type="checkbox"
              data-testid={`sms-checkbox-${tag || source}`}
              checked={sms}
              onChange={(e) => { setSms(e.target.checked); setError(""); }}
              style={{ width: 14, height: 14, accentColor: dark ? "#fff" : "#111" }}
            />
            {smsLabel}
          </label>
        )}
        {showSms && sms && !done && (
          <>
            <input
              data-testid={`phone-input-${tag || source}`}
              type="tel"
              autoComplete="tel-national"
              inputMode="tel"
              aria-label="Mobile number"
              value={phone}
              onChange={(e) => { setPhone(formatPhone(e.target.value)); setError(""); }}
              placeholder="MOBILE NUMBER (US)"
              className="t-mono-sm w-full outline-none px-[15px] mt-[10px]"
              style={{
                height: 52,
                border: `1px solid ${border}`,
                background: dark ? "transparent" : "var(--paper)",
                color: textColor,
              }}
            />
            <p className="mt-[10px]" style={fine} data-testid="sms-consent-text">
              {SMS_CONSENT} See our <Link to="/sms-terms" style={linkStyle}>SMS Terms</Link> and <Link to="/privacy" style={linkStyle}>Privacy Policy</Link>.
            </p>
          </>
        )}
        {error && <p role="alert" className="t-mono-xs mt-[10px]" data-testid={`email-error-${tag || source}`} style={{ color: dark ? "var(--paper)" : "var(--ink)" }}>{error}</p>}
        {done ? (
          <p className="t-mono-xs mt-[10px]" data-testid="email-capture-success" style={{ color: dark ? "var(--muted-dark)" : "var(--muted)" }}>
            {successText}
          </p>
        ) : (
          <p className="mt-[10px]" style={fine}>
            {EMAIL_CONSENT} <Link to="/privacy" style={linkStyle}>Privacy Policy</Link>.
          </p>
        )}
      </form>
    </div>
  );
}
