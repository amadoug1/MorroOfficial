// Signup wording and helpers shared by every form on the site.
// The backend stores its own copy of this wording with each signup, so if you change
// the text here, bump CONSENT_VERSION in backend/audience.py to match.
import { api } from "./store";

export const EMAIL_CONSENT =
  "By joining, you agree to receive emails from MORRO OFFICIAL about restocks and news. Unsubscribe any time.";

export const SMS_CONSENT =
  "By submitting your number, you agree to receive recurring automated marketing text messages (such as restock alerts and news) from MORRO OFFICIAL at the number provided. Consent is not a condition of purchase. Message frequency varies. Message and data rates may apply. Reply HELP for help or STOP to cancel.";

const STATE_KEY = "morro_list";
const UTM_KEY = "morro_utm";

// Remember first-touch campaign info (e.g. ?utm_source=instagram) so the owner can see
// which posts bring in subscribers.
export function captureUtm() {
  try {
    if (sessionStorage.getItem(UTM_KEY)) return;
    const p = new URLSearchParams(window.location.search);
    const utm = {};
    ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "ref"].forEach((k) => {
      if (p.get(k)) utm[k] = p.get(k);
    });
    sessionStorage.setItem(UTM_KEY, JSON.stringify(utm));
  } catch { /* storage unavailable */ }
}

function utm() {
  try {
    return JSON.parse(sessionStorage.getItem(UTM_KEY) || "{}");
  } catch {
    return {};
  }
}

// Saved in localStorage and a 1-year cookie, so the popup still remembers someone
// if one of the two gets cleared.
function readCookie() {
  const m = document.cookie.match(new RegExp(`(?:^|; )${STATE_KEY}=([^;]*)`));
  try { return m ? JSON.parse(decodeURIComponent(m[1])) : {}; } catch { return {}; }
}

export function listState() {
  let local = {};
  try { local = JSON.parse(localStorage.getItem(STATE_KEY) || "{}"); } catch { /* storage unavailable */ }
  return { ...readCookie(), ...local };
}

export function setListState(patch) {
  const next = JSON.stringify({ ...listState(), ...patch, at: Date.now() });
  try { localStorage.setItem(STATE_KEY, next); } catch { /* storage unavailable */ }
  try {
    document.cookie = `${STATE_KEY}=${encodeURIComponent(next)}; max-age=31536000; path=/; SameSite=Lax; Secure`;
  } catch { /* cookies blocked */ }
}

export function validEmail(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((v || "").trim());
}

export function validUsPhone(v) {
  let d = (v || "").replace(/\D/g, "");
  if (d.length === 11 && d[0] === "1") d = d.slice(1);
  return d.length === 10 && !"01".includes(d[0]);
}

// Formats as the shopper types: (215) 555-0134
export function formatPhone(v) {
  let d = (v || "").replace(/\D/g, "");
  if (d.length === 11 && d[0] === "1") d = d.slice(1);
  d = d.slice(0, 10);
  if (d.length < 4) return d;
  if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

export async function subscribe({ email, phone = "", sms = false, source, tag = "", website = "" }) {
  const { data } = await api.post("/subscribe", {
    email: email.trim(),
    phone: sms ? phone : "",
    sms_consent: sms,
    source,
    tag,
    page: window.location.pathname,
    utm: utm(),
    website,
  });
  setListState({ email: true, ...(sms ? { sms: true } : {}) });
  return data;
}

export function errorText(err) {
  const d = err?.response?.data?.detail;
  if (typeof d === "string") return d.toUpperCase();
  if (err?.response?.status === 422) return "ENTER A VALID EMAIL ADDRESS";
  return "SOMETHING WENT WRONG — TRY AGAIN";
}
