import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/store";
import { Title, Label, Notice, Pill, Choice, when, errText } from "./ui";

const THREE = [["off", "OFF"], ["ask", "ASK ME"], ["auto", "AUTO"]];
const TWO = [["off", "OFF"], ["auto", "ON"]];

const RULES = [
  ["restock", "BACK IN STOCK", "When a sold-out size returns, tells the people waiting for it. Waits 5 minutes first, so you can finish typing.", THREE],
  ["drop", "DROP IS LIVE", "Tells the whole list the moment your Drop Mode timer ends.", THREE],
  ["sale", "SALE STARTS / LAST HOURS", "One message when a sale begins, and one 6 hours before it ends.", THREE],
  ["almost_gone", "ALMOST GONE", "When 5 or fewer are left in total, tells people who haven't bought yet.", THREE],
  ["checkout", "LEFT AT CHECKOUT", "One email after an hour, only to people already on your list. At most one a week each.", TWO],
  ["low_stock", "LOW STOCK ALERT TO YOU", "Emails you when a size drops to 2.", TWO],
];
const NAMES = Object.fromEntries(RULES.map(([k, l]) => [k, l]));

const people = (a = {}) => [a.emails ? `${a.emails} EMAIL${a.emails === 1 ? "" : "S"}` : "", a.sms ? `${a.sms} TEXT${a.sms === 1 ? "" : "S"}` : ""].filter(Boolean).join(" · ");

export default function Automations({ refreshBadge, go }) {
  const [d, setD] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(() => api.get("/admin/automations").then(({ data }) => setD(data))
    .catch((e) => setMsg(errText(e, "Couldn't load this. Refresh the page."))), []);
  useEffect(() => { load(); }, [load]);

  const setMode = async (key, mode) => {
    const before = d;
    setD({ ...d, modes: { ...d.modes, [key]: mode } });
    setMsg("");
    try { setD((await api.put("/admin/automations", { modes: { [key]: mode } })).data); }
    catch (e) { setD(before); setMsg(errText(e, "That didn't save. Try again.")); }
  };

  const act = async (c, what) => {
    if (what === "approve" && !window.confirm(`Send this to ${people(c.audience_size).toLowerCase()} now?\n\nOnce it goes out it can't be unsent.`)) return;
    setBusy(c.id);
    setMsg("");
    try {
      setD((await api.post(`/admin/automations/${c.id}/${what}`)).data);
      setMsg(what === "approve" ? "Sending now." : "Thrown away. Nothing was sent.");
      setTimeout(load, 4000);
    } catch (e) { setMsg(errText(e)); load(); }
    finally { setBusy(""); refreshBadge?.(); }
  };

  if (!d) return <div><Title>AUTOMATIONS</Title><p className="t-mono-xs" style={{ color: "var(--muted)" }}>{msg || "LOADING…"}</p></div>;

  return (
    <div className="max-w-[820px]" data-testid="studio-automations">
      <Title>AUTOMATIONS</Title>
      {msg && <p className="t-mono-xs mb-[16px]" role="status" data-testid="auto-msg">{msg}</p>}

      {d.waiting.length > 0 && (
        <div className="mb-[36px]">
          <Label>WAITING FOR YOUR OK</Label>
          {d.waiting.map((c) => (
            <div key={c.id} className="p-[18px] mb-[10px]" style={{ border: "1px solid var(--ink)" }} data-testid="auto-waiting">
              <div className="flex flex-wrap items-center gap-[10px] mb-[10px]">
                <Pill dark>{NAMES[c.rule]}</Pill>
                <span className="t-mono-xs" style={{ color: "var(--muted)" }}>{people(c.audience_size)} · SEND BY {when(c.expires_at)}</span>
              </div>
              <p className="font-display" style={{ fontSize: 20, lineHeight: 1.15 }}>{c.subject}</p>
              <p className="t-body mt-[8px]" style={{ fontSize: 14, whiteSpace: "pre-line" }}>{c.body}</p>
              {c.sms_enabled && <p className="t-mono-xs mt-[10px]" style={{ color: "var(--muted)", overflowWrap: "anywhere" }}>TEXT: {c.sms_text}</p>}
              <div className="grid grid-cols-2 gap-[10px] mt-[16px] md:max-w-[360px]">
                <button type="button" className="btn-secondary" style={{ height: 46, fontSize: 12, padding: "0 10px" }} disabled={!!busy} onClick={() => act(c, "dismiss")}>DON'T SEND</button>
                <button type="button" className="btn-primary" style={{ height: 46, fontSize: 12, padding: "0 10px" }} disabled={!!busy} onClick={() => act(c, "approve")} data-testid="auto-approve">{busy === c.id ? "…" : "SEND IT"}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {RULES.map(([k, label, hint, options]) => (
        <div key={k} className="flex flex-wrap items-center justify-between gap-x-[24px] gap-y-[12px] py-[18px]" style={{ borderTop: "1px solid var(--hairline)" }}>
          <div className="flex-1 min-w-[240px]">
            <p className="t-mono-sm">{label}</p>
            <p className="t-body mt-[4px]" style={{ fontSize: 14, color: "var(--muted)" }}>{hint}</p>
          </div>
          <Choice label={label} value={d.modes[k]} options={options} onChange={(v) => setMode(k, v)} testid={`auto-${k}`} />
        </div>
      ))}

      <div className="mt-[24px]">
        <Notice>
          ASK ME: THE MESSAGE IS WRITTEN AND EMAILED TO YOU, BUT WAITS HERE FOR YOUR OK. AUTO: IT GOES OUT BY ITSELF.{" "}
          {d.sms_ready ? "TEXTS ONLY GO OUT 11 AM TO 9 PM NEW YORK TIME." : <>THESE GO BY EMAIL UNTIL TEXTS ARE ON. <button type="button" style={{ textDecoration: "underline" }} onClick={() => go("connections")}>CONNECT TEXTS</button></>}
        </Notice>
      </div>

      {(d.history.length > 0 || d.reminders > 0) && (
        <div className="mt-[36px]">
          <Label>WHAT IT HAS SENT</Label>
          {d.reminders > 0 && <p className="t-mono-xs py-[12px]" style={{ borderTop: "1px solid var(--hairline)" }}>LEFT AT CHECKOUT · {d.reminders} REMINDER{d.reminders === 1 ? "" : "S"} SO FAR</p>}
          {d.history.map((c) => (
            <div key={c.id} className="py-[12px]" style={{ borderTop: "1px solid var(--hairline)" }}>
              <div className="flex flex-wrap items-center gap-x-[12px] gap-y-[6px]">
                <span className="t-mono-sm flex-1 min-w-[200px]">{c.subject}</span>
                <Pill dark={c.status === "scheduled"}>{c.status.toUpperCase()}</Pill>
                <span className="t-mono-xs" style={{ color: "var(--muted)" }}>{when(c.scheduled_at || c.sent_at || c.created_at)}{c.results ? ` · ${people(c.results) || "0 SENT"}` : ""}</span>
              </div>
              {(c.results?.error || c.results?.sms_note) && <p className="t-mono-xs mt-[4px]" style={{ color: c.results.error ? "#B00020" : "var(--muted)" }}>{c.results.error || c.results.sms_note}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
