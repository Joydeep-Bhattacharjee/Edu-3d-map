import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { AUTH_MODE, signIn } from "../../auth/session";

const SAFE_NEXT = /^\/(?!\/)[\w\-/]*$/;

/** Only same-site paths, so a crafted ?next= cannot send people elsewhere. */
function safeNext(value: string | null): string {
  return value && SAFE_NEXT.test(value) ? value : "/upload";
}

export default function SignInPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [isBusy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSent, setSent] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await signIn(email.trim().toLowerCase());
      if (result.kind === "check_email") setSent(true);
      else navigate(safeNext(params.get("next")), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  };

  if (isSent) {
    return (
      <div className="mx-auto max-w-md space-y-3 p-6">
        <h1 className="text-2xl font-semibold">Check your email</h1>
        <p className="text-ink-2">
          We sent a sign-in link to <strong>{email}</strong>. Open it on this device to continue.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md p-6">
      <form onSubmit={handleSubmit} className="plate space-y-4 p-5">
        <div>
          <p className="eyebrow">Campus Twin</p>
          <h1 className="text-2xl font-semibold">Sign in</h1>
          <p className="mt-1 text-sm text-ink-2">
            Use your university email. Browsing the map never needs an account; uploading and reporting do.
          </p>
        </div>
        <label className="block space-y-1 text-sm">
          <span className="font-semibold">University email</span>
          <input
            type="email"
            className="field"
            required
            autoComplete="email"
            maxLength={254}
            placeholder="you@university.edu"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        {error && (
          <p className="text-sm text-occupied" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-ink w-full" disabled={isBusy}>
          {isBusy ? "Signing in…" : AUTH_MODE === "supabase" ? "Email me a sign-in link" : "Sign in"}
        </button>
        {AUTH_MODE === "dev" && (
          <p className="text-xs text-ink-3">
            Development mode: no email is sent. Try admin@example.edu or moderator@example.edu with the seed data.
          </p>
        )}
      </form>
    </div>
  );
}
