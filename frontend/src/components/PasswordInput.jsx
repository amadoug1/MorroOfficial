import { useState } from "react";

/* Password field with a SHOW / HIDE switch inside it. */
export default function PasswordInput({ style = {}, className = "", ...props }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative w-full">
      <input {...props} type={shown ? "text" : "password"} className={className}
        autoCapitalize="none" autoCorrect="off" spellCheck={false}
        style={{ ...style, paddingRight: 70 }} />
      <button type="button" onClick={() => setShown((s) => !s)}
        aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown}
        data-testid={props["data-testid"] ? `${props["data-testid"]}-toggle` : undefined}
        className="t-mono-xs absolute top-0 right-0 h-full px-[14px]"
        style={{ color: "var(--muted)", background: "none", border: "none", letterSpacing: ".14em" }}>
        {shown ? "HIDE" : "SHOW"}
      </button>
    </div>
  );
}
