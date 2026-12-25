import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, useStore, ADMIN_TOKEN_KEY } from "../lib/store";
import { usePageTitle } from "@/lib/usePageTitle";
import PasswordInput from "@/components/PasswordInput";

// Remembers this browser after a successful code, so the code is only asked on new devices.
export const DEVICE_KEY = "morro_device";
const detail = (err, fallback) => (typeof err.response?.data?.detail === "string" ? err.response.data.detail : fallback);

export default function Account() {
  usePageTitle("Staff sign in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // Second step: { challenge, sent_to } once the password is right on a new device.
  const [step, setStep] = useState(null);
  const [code, setCode] = useState("");
  const [remember, setRemember] = useState(true);
  const [note, setNote] = useState("");
  const navigate = useNavigate();
  const { refreshSettings } = useStore();

  const done = async (data) => {
    localStorage.setItem(ADMIN_TOKEN_KEY, data.token);
    if (data.device) localStorage.setItem(DEVICE_KEY, data.device);
    await refreshSettings();
    navigate("/admin");
  };

  const submit = async (e) => {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      const device = localStorage.getItem(DEVICE_KEY) || undefined;
      const { data } = await api.post("/auth/login", { email, password, device });
      if (data.two_step) { setStep(data); setCode(""); setNote(""); } else await done(data);
    } catch (err) {
      setError(detail(err, "SIGN IN FAILED"));
    } finally { setLoading(false); }
  };

  const verify = async (e) => {
    e?.preventDefault();
    if (code.length !== 6) return;
    setError(""); setLoading(true);
    try {
      const { data } = await api.post("/auth/verify", { challenge: step.challenge, code, remember });
      await done(data);
    } catch (err) {
      const msg = detail(err, "THAT DIDN'T WORK");
      setError(msg);
      setCode("");
      if (/expired|again for a new/i.test(msg)) setStep(null);
    } finally { setLoading(false); }
  };

  const resend = async () => {
    setError(""); setNote("");
    try {
      const { data } = await api.post("/auth/resend", { challenge: step.challenge });
      setStep(data); setCode(""); setNote("NEW CODE SENT.");
    } catch (err) { setError(detail(err, "COULDN'T SEND A NEW CODE")); }
  };

  const field = { border: "1px solid var(--ink)", height: 52, padding: "0 15px" };

  return (
    <div className="px-[20px] pt-[60px] pb-[80px]" data-testid="account-page">
      <div className="max-w-[400px] mx-auto">
        <h1 className="font-display mb-[10px]" style={{ fontSize: "min(32px, 8.4vw)", lineHeight: 1.1 }}>{step ? "CHECK YOUR EMAIL" : "ACCOUNT"}</h1>

        {!step ? (
          <>
            <p className="t-body mb-[40px]" style={{ color: "var(--muted)" }}>
              Store staff sign in to the admin studio below.
            </p>
            <form onSubmit={submit} className="flex flex-col gap-[15px]" data-testid="login-form">
              <input data-testid="login-email" type="email" autoComplete="username" required placeholder="EMAIL ADDRESS" className="t-mono-sm bg-transparent outline-none w-full" style={field}
                value={email} onChange={(e) => setEmail(e.target.value)} />
              <PasswordInput data-testid="login-password" autoComplete="current-password" required placeholder="PASSWORD" className="t-mono-sm bg-transparent outline-none w-full" style={field}
                value={password} onChange={(e) => setPassword(e.target.value)} />
              {error && <p className="t-mono-xs" data-testid="login-error">{error}</p>}
              <button data-testid="login-submit" type="submit" className="btn-primary" disabled={loading}>
                {loading ? "SIGNING IN…" : "SIGN IN"}
              </button>
            </form>
          </>
        ) : (
          <>
            <p className="t-body mb-[34px]" style={{ color: "var(--muted)" }}>
              This device is new, so we emailed a 6-digit code to <span style={{ color: "var(--ink)" }}>{step.sent_to}</span>. It expires in 10 minutes.
            </p>
            <form onSubmit={verify} className="flex flex-col gap-[15px]" data-testid="code-form">
              <input data-testid="login-code" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6}
                placeholder="000000" aria-label="6-digit code" className="font-mono bg-transparent outline-none w-full text-center"
                style={{ ...field, height: 64, fontSize: 28, letterSpacing: "0.5em", paddingLeft: "0.5em" }}
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
              <label className="t-mono-xs flex items-center gap-[10px] cursor-pointer select-none" style={{ color: "var(--muted)" }}>
                <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} data-testid="login-remember"
                  style={{ width: 16, height: 16, accentColor: "var(--ink)" }} />
                DON'T ASK AGAIN ON THIS DEVICE FOR 30 DAYS
              </label>
              {error && <p className="t-mono-xs" data-testid="login-error">{error}</p>}
              {note && !error && <p className="t-mono-xs" role="status">{note}</p>}
              <button data-testid="code-submit" type="submit" className="btn-primary" disabled={loading || code.length !== 6}
                style={{ opacity: code.length === 6 ? 1 : 0.4 }}>
                {loading ? "CHECKING…" : "CONFIRM"}
              </button>
              <div className="flex justify-between mt-[4px]">
                <button type="button" className="t-mono-xs" style={{ color: "var(--muted)", textDecoration: "underline" }}
                  onClick={() => { setStep(null); setError(""); setPassword(""); }}>← BACK</button>
                <button type="button" className="t-mono-xs" style={{ color: "var(--muted)", textDecoration: "underline" }}
                  onClick={resend} data-testid="code-resend">SEND A NEW CODE</button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
