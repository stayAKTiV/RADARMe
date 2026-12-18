import { lazy, Suspense, useState, type FormEvent } from "react";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { KeyRound, Lock, Mail } from "lucide-react";
import { ROOMS } from "@/config/environment";
import { getServerSession, signInArtist } from "@/lib/session.functions";

/**
 * Room 05 — RADARMusic Distribution Services (RESTRICTED)
 * ======================================================
 *
 * The professional studio. Deliberately separate from the public RADARMusic
 * celestial universe at /radarmusic, and separate from the RADARHub
 * submission station at /hub/distribution.
 *
 * ACCESS — SERVER-ENFORCED, PER ARTIST
 * ------------------------------------
 * The loader below runs on the server and reads an HttpOnly, HMAC-signed
 * session cookie. The studio markup is only produced when that cookie verifies
 * *and* the account it names still exists in the `users` table.
 *
 * Each artist signs in with their own email and password. The password is
 * verified against that account's own scrypt hash — there is no shared secret,
 * so revoking one artist does not affect another, and two artists who happen to
 * choose the same password still get different hashes.
 *
 * A visitor cannot reach the studio by writing localStorage, by editing the
 * DOM, or by forging a cookie: the signature is checked with a key that never
 * leaves the server, and the account is re-read from the table on every load.
 */

const room = ROOMS.distribution;

// The Distribution Services GL stage (Room 05) pulls three.js, so it is split
// out of the route chunk and fetched only after the server gate has passed.
// It is never imported or rendered on the unauthenticated path.
const DistributionStage = lazy(() =>
  import("@/components/rooms/DistributionStage").then((m) => ({ default: m.DistributionStage })),
);

export const Route = createFileRoute("/distribution")({
  head: () => ({
    meta: [
      { title: `${room.title} — RADARMe` },
      { name: "description", content: room.description },
    ],
  }),
  // Runs on the server for the initial request and on the client for
  // subsequent navigations. Either way the answer comes from the signed cookie.
  loader: async () => await getServerSession(),
  component: DistributionStudio,
});

function DistributionStudio() {
  const session = Route.useLoaderData();

  if (!session.authenticated) return <RestrictedGate />;

  // Authenticated only: the restricted studio is a registry-driven GL room.
  return (
    <Suspense fallback={null}>
      <DistributionStage />
    </Suspense>
  );
}

/**
 * The restricted-room gate.
 *
 * Submits the artist's own email and password to the server. The server
 * decides; this component only renders the outcome. A wrong password never
 * reveals whether an account exists, and a correct one sets an HttpOnly cookie
 * this component cannot read or forge.
 */
function RestrictedGate() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!email.includes("@")) {
      setError("Enter the email address on your artist account.");
      return;
    }
    if (!password) {
      setError("Enter your password.");
      return;
    }
    setBusy(true);
    try {
      await signInArtist({ data: { email: email.trim(), password } });
      setPassword("");
      // Re-run the loader so the server re-evaluates the new cookie.
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-[70svh] place-items-center px-4">
      <div className="glass w-full max-w-md rounded-[2rem] p-8 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-surface-2 text-gold hairline">
          <Lock size={22} />
        </span>
        <p className="mt-5 text-[11px] uppercase tracking-[0.28em] text-muted-foreground">
          Room {room.number} · Restricted
        </p>
        <h1 className="mt-2 font-display text-2xl font-semibold">{room.title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          The professional studio is a restricted room. Sign in with your artist account to manage
          releases, DSP delivery and the RADARKit workspace.
        </p>

        <form onSubmit={onSubmit} noValidate className="mt-6 space-y-3 text-left">
          <label
            htmlFor="studio-email"
            className="block text-[11px] uppercase tracking-[0.2em] text-muted-foreground"
          >
            Email
          </label>
          <div className="flex items-center gap-2 rounded-lg bg-surface-2 px-3 hairline">
            <Mail size={14} className="shrink-0 text-muted-foreground" />
            <input
              id="studio-email"
              type="email"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={busy}
              className="min-h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground/60"
              placeholder="you@artist.com"
            />
          </div>

          <label
            htmlFor="studio-password"
            className="block text-[11px] uppercase tracking-[0.2em] text-muted-foreground"
          >
            Password
          </label>
          <div className="flex items-center gap-2 rounded-lg bg-surface-2 px-3 hairline">
            <KeyRound size={14} className="shrink-0 text-muted-foreground" />
            <input
              id="studio-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
              className="min-h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground/60"
              placeholder="••••••••"
            />
          </div>

          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-10 w-full items-center justify-center rounded-lg bg-gold px-4 text-sm font-semibold text-gold-foreground transition-transform active:scale-95 disabled:opacity-60"
          >
            {busy ? "Signing in…" : "Sign in to the studio"}
          </button>
        </form>

        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Link
            to="/auth/register"
            className="inline-flex min-h-10 items-center rounded-lg bg-surface-2 px-4 text-sm font-medium text-foreground hairline transition-transform active:scale-95"
          >
            Create an artist account
          </Link>
          <Link
            to="/"
            className="inline-flex min-h-10 items-center gap-1 rounded-lg bg-surface-2 px-4 text-sm font-medium text-foreground hairline transition-transform active:scale-95"
          >
            Back to the hallway
          </Link>
        </div>

        <p className="mt-5 text-[11px] leading-relaxed text-muted-foreground/70">
          Access is verified on the server against your own account. The studio content is not sent
          to a browser that has not signed in.
        </p>
      </div>
    </div>
  );
}
