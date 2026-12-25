import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "@/lib/store";
import { usePageTitle } from "@/lib/usePageTitle";
import { setListState } from "@/lib/consent";

// Linked from the footer of every marketing email: /unsubscribe?t=<token>
export default function Unsubscribe() {
  usePageTitle("Email preferences");
  const [params] = useSearchParams();
  const token = params.get("t") || "";
  const [sub, setSub] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!token) { setError("This link is missing its code. Use the unsubscribe link in any MORRO email."); return; }
    api.get(`/subscription/${encodeURIComponent(token)}`)
      .then(({ data }) => setSub(data))
      .catch(() => setError("This link isn't valid anymore. Email contact@morroofficial.com and we'll remove you by hand."));
  }, [token]);

  const act = async (path, body, msg) => {
    setBusy(path + (body.channel || ""));
    try {
      const { data } = await api.post(path, { token, ...body });
      setSub(data);
      setNote(msg);
      setListState({ email: data.email_status === "subscribed" });
    } catch {
      setNote("That didn't go through. Try again.");
    } finally {
      setBusy("");
    }
  };

  const emailOn = sub?.email_status === "subscribed";
  const smsOn = sub && ["subscribed", "pending"].includes(sub.sms_status);

  return (
    <div className="px-[20px] md:px-[40px] pt-[40px] pb-[100px]" data-testid="unsubscribe-page">
      <div className="pb-[15px] mb-[40px]" style={{ borderBottom: "1px solid var(--ink)" }}>
        <h1 className="font-display" style={{ fontSize: "min(32px, 8.4vw)", lineHeight: 1.1 }}>PREFERENCES</h1>
      </div>
      <div className="max-w-[560px]">
        {error && <p className="t-body-copy" data-testid="unsub-error">{error}</p>}
        {sub && (
          <>
            <p className="t-mono-sm mb-[30px]" style={{ color: "var(--muted)" }}>{sub.email}{sub.phone ? ` · ${sub.phone}` : ""}</p>

            <Row
              label="EMAIL — RESTOCKS AND NEWS"
              state={emailOn ? "ON" : "OFF"}
              action={emailOn ? "UNSUBSCRIBE" : "RESUBSCRIBE"}
              busy={busy === "/unsubscribeemail" || busy === "/resubscribe"}
              onClick={() => emailOn
                ? act("/unsubscribe", { channel: "email" }, "You're unsubscribed from MORRO emails. Order receipts still arrive as normal.")
                : act("/resubscribe", {}, "Welcome back. Drop emails are on again.")}
              testid="unsub-email"
            />
            {sub.phone && (
              <Row
                label="TEXTS — DROP ALERTS"
                state={smsOn ? "ON" : "OFF"}
                action={smsOn ? "STOP TEXTS" : null}
                busy={busy === "/unsubscribesms"}
                onClick={() => act("/unsubscribe", { channel: "sms" }, "Texts are off. You won't get any more drop alerts by text.")}
                testid="unsub-sms"
              />
            )}
            {note && <p className="t-body-copy mt-[25px]" role="status" data-testid="unsub-note">{note}</p>}
            <p className="mt-[40px]" style={{ fontSize: 12, lineHeight: 1.7, color: "var(--muted)" }}>
              Want your data deleted entirely? Email contact@morroofficial.com. Read our{" "}
              <Link to="/privacy" style={{ textDecoration: "underline" }}>Privacy Policy</Link>.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function Row({ label, state, action, onClick, busy, testid }) {
  return (
    <div className="flex items-center justify-between gap-[20px] py-[18px]" style={{ borderTop: "1px solid var(--hairline)" }}>
      <div>
        <p className="t-mono-sm">{label}</p>
        <p className="t-mono-xs mt-[4px]" style={{ color: "var(--muted)" }} data-testid={`${testid}-state`}>{state}</p>
      </div>
      {action && (
        <button className="btn-secondary shrink-0" style={{ height: 44, fontSize: 12, padding: "0 18px" }} onClick={onClick} disabled={busy} data-testid={testid}>
          {busy ? "…" : action}
        </button>
      )}
    </div>
  );
}
