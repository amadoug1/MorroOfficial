import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, useStore, ADMIN_TOKEN_KEY } from "@/lib/store";
import { Title, Label, Notice, field, when, errText } from "./ui";
import PasswordInput from "@/components/PasswordInput";
import { DEVICE_KEY } from "@/pages/Account";

export default function Account({ auth }) {
  const navigate = useNavigate();
  const { refreshSettings } = useStore();
  const [pw, setPw] = useState({ current: "", next: "", repeat: "" });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setPw((p) => ({ ...p, [k]: v }));

  const tooShort = pw.next.length > 0 && pw.next.length < 10;
  const mismatch = pw.repeat.length > 0 && pw.next !== pw.repeat;
  const ready = pw.current && pw.next.length >= 10 && pw.next === pw.repeat;

  const change = async (e) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true); setMsg("");
    try {
      const { data } = await api.post("/auth/password", { current_password: pw.current, new_password: pw.next });
      localStorage.setItem(ADMIN_TOKEN_KEY, data.token);
      if (data.device) localStorage.setItem(DEVICE_KEY, data.device);
      setPw({ current: "", next: "", repeat: "" });
      setMsg("PASSWORD CHANGED. EVERY OTHER DEVICE WAS SIGNED OUT.");
    } catch (err) { setMsg(errText(err, "COULDN'T CHANGE THE PASSWORD.").toUpperCase()); } finally { setBusy(false); }
  };

  const signOutEverywhere = async () => {
    if (!window.confirm("Sign out of Studio on every device, including this one?")) return;
    await api.post("/auth/logout-all").catch(() => {});
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    localStorage.removeItem(DEVICE_KEY);
    await refreshSettings();
    navigate("/account");
  };

  const devices = (auth.trusted_devices || []).filter((d) => d.expires > new Date().toISOString());

  const last = auth.last_login;

  return (
    <div className="max-w-[560px]" data-testid="studio-account">
      <Title>ACCOUNT</Title>
      <p className="t-mono-xs mb-[6px]" style={{ color: "var(--muted)" }}>SIGNED IN AS</p>
      <p className="t-mono-sm mb-[8px]">{auth.email}</p>
      {last && <p className="t-mono-xs mb-[30px]" style={{ color: "var(--muted)" }}>THIS SIGN-IN: {when(last.at).toUpperCase()}</p>}

      <form onSubmit={change} className="flex flex-col gap-[16px] pt-[18px]" style={{ borderTop: "1px solid var(--hairline)" }}>
        <p className="t-mono-sm">CHANGE PASSWORD</p>
        {/* Hidden username lets password managers save the new password against the right account. */}
        <input type="email" autoComplete="username" value={auth.email} readOnly hidden />
        <div><Label>CURRENT PASSWORD</Label>
          <PasswordInput autoComplete="current-password" className="t-mono-sm outline-none" style={field}
            value={pw.current} onChange={(e) => set("current", e.target.value)} data-testid="pw-current" /></div>
        <div><Label hint="at least 10 characters; a short phrase is easiest">NEW PASSWORD</Label>
          <PasswordInput autoComplete="new-password" className="t-mono-sm outline-none" style={field}
            value={pw.next} onChange={(e) => set("next", e.target.value)} data-testid="pw-new" />
          {tooShort && <p className="t-mono-xs mt-[6px]" style={{ color: "var(--muted)" }}>{10 - pw.next.length} MORE CHARACTERS</p>}</div>
        <div><Label>REPEAT NEW PASSWORD</Label>
          <PasswordInput autoComplete="new-password" className="t-mono-sm outline-none" style={field}
            value={pw.repeat} onChange={(e) => set("repeat", e.target.value)} data-testid="pw-repeat" />
          {mismatch && <p className="t-mono-xs mt-[6px]">DOESN'T MATCH</p>}</div>
        <div className="flex items-center gap-[16px]">
          <button type="submit" className="btn-primary" style={{ height: 50, padding: "0 34px", opacity: ready ? 1 : 0.4 }}
            disabled={!ready || busy} data-testid="pw-save">{busy ? "SAVING…" : "SAVE PASSWORD"}</button>
          {msg && <span className="t-mono-xs" role="status" data-testid="pw-msg">{msg}</span>}
        </div>
      </form>

      <div className="mt-[44px] pt-[18px] flex flex-col gap-[12px]" style={{ borderTop: "1px solid var(--hairline)" }}>
        <p className="t-mono-sm">SECURITY</p>
        <Notice>
          A NEW PHONE OR COMPUTER NEEDS A 6-DIGIT CODE EMAILED TO {auth.email.toUpperCase()}, THEN IT'S REMEMBERED FOR 30 DAYS.
          YOU GET AN EMAIL ON EVERY SIGN-IN, AND 5 WRONG PASSWORDS PAUSE SIGN-IN FOR 15 MINUTES.
        </Notice>
        <div>
          <p className="t-mono-xs mb-[8px]" style={{ color: "var(--muted)" }}>REMEMBERED DEVICES</p>
          {devices.length === 0 && <p className="t-mono-xs">NONE YET</p>}
          {devices.map((d, i) => (
            <div key={i} className="flex justify-between py-[9px] t-mono-xs" style={{ borderTop: "1px solid var(--hairline)" }}>
              <span>{(d.device || "UNKNOWN DEVICE").toUpperCase()}</span>
              <span style={{ color: "var(--muted)" }}>SINCE {when(d.created).toUpperCase()}</span>
            </div>
          ))}
        </div>
        <div>
          <button type="button" className="t-mono-sm py-[12px] px-[20px]" style={{ border: "1px solid var(--ink)" }}
            onClick={signOutEverywhere} data-testid="logout-all">SIGN OUT EVERYWHERE</button>
          <p className="t-mono-xs mt-[8px]" style={{ color: "var(--muted)" }}>USE THIS IF A PHONE OR LAPTOP IS LOST. IT ALSO FORGETS EVERY REMEMBERED DEVICE.</p>
        </div>
      </div>
    </div>
  );
}
