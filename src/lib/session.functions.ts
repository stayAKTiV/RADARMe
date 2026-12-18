import { createServerFn } from "@tanstack/react-start";
import { deleteCookie, getCookie, setCookie } from "@tanstack/react-start/server";

import {
  issueSessionFor,
  readSession,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  toPublicSession,
  type PublicSession,
} from "./session.server";
import {
  authenticate,
  createUser,
  findUserByEmail,
  markOnboarded,
  updateProfile,
  type ProfilePatch,
} from "./users.server";
import {
  confirmVerificationCode,
  issueVerificationCode,
  readDevVerificationCode,
} from "./security/emailVerification.server";
import { getRuntimeRateLimiter } from "./security/rateLimit.server";

/**
 * Server-side session functions.
 * ==============================
 *
 * Every call runs on the server. The browser never sees the signing key and
 * never sees the raw token — only the derived `PublicSession`.
 *
 * `createServerFn` is the only route into `session.server.ts` and
 * `users.server.ts`, which is what keeps the secret and the password hashes out
 * of the client bundle.
 *
 * The account store is now async (D1 on Cloudflare Workers, SQLite on Node),
 * so every store call below is awaited.
 */

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  /** Secure everywhere except a plain-HTTP local dev server. */
  secure: import.meta.env?.PROD === true || process.env.NODE_ENV === "production",
};

const authRateLimiter = getRuntimeRateLimiter();

async function enforceRateLimit(key: string, limit: number, windowSeconds: number): Promise<void> {
  const decision = await authRateLimiter.check(key, limit, windowSeconds);
  if (!decision.allowed) throw new Error("Too many attempts. Please try again later.");
}

export const getServerSession = createServerFn({ method: "GET" }).handler(
  async (): Promise<PublicSession> => {
    const token = getCookie(SESSION_COOKIE);
    const verified = await readSession(token);
    return toPublicSession(verified);
  },
);

/**
 * Sign in with an artist account.
 *
 * The password is verified against that account's own scrypt hash. There is no
 * shared secret anywhere in this path: two artists with the same password get
 * different hashes (different salts), and revoking one account does not touch
 * the other.
 *
 * Failure is deliberately uniform — "email or password is not correct" for an
 * unknown email, a wrong password and a malformed row alike — so the endpoint
 * cannot be used to discover which emails have accounts.
 */
export const signInArtist = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    if (typeof data !== "object" || data === null) throw new Error("Missing credentials");
    const { email, password } = data as { email?: unknown; password?: unknown };
    if (typeof email !== "string" || email.trim().length === 0) {
      throw new Error("Enter your email address.");
    }
    if (typeof password !== "string" || password.length === 0) {
      throw new Error("Enter your password.");
    }
    if (email.length > 320) throw new Error("That email address is too long.");
    if (password.length > 512) throw new Error("That password is too long.");
    return { email, password };
  })
  .handler(async ({ data }): Promise<PublicSession> => {
    await enforceRateLimit(`sign-in:${data.email.trim().toLowerCase()}`, 10, 15 * 60);
    const user = await authenticate(data.email, data.password);
    if (!user) {
      throw new Error("That email or password is not correct.");
    }

    const token = await issueSessionFor(user);
    setCookie(SESSION_COOKIE, token, { ...COOKIE_OPTIONS, maxAge: SESSION_TTL_SECONDS });

    const verified = await readSession(token);
    return toPublicSession(verified);
  });

/**
 * Create an artist account and sign it in.
 *
 * The account is created in the `users` table with its own scrypt hash. The
 * response is the same `PublicSession` shape as sign-in, so the caller does not
 * need a second round trip.
 */
export const registerArtist = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    if (typeof data !== "object" || data === null) throw new Error("Missing details");
    const { email, password, displayName } = data as {
      email?: unknown;
      password?: unknown;
      displayName?: unknown;
    };
    if (typeof email !== "string" || email.trim().length === 0) {
      throw new Error("Enter your email address.");
    }
    if (typeof password !== "string" || password.length < 10) {
      throw new Error("Choose a password of at least 10 characters.");
    }
    if (password.length > 512) throw new Error("That password is too long.");
    if (displayName !== undefined && typeof displayName !== "string") {
      throw new Error("That display name is not valid.");
    }
    return { email, password, displayName: displayName as string | undefined };
  })
  .handler(async ({ data }): Promise<PublicSession> => {
    await enforceRateLimit(`registration:${data.email.trim().toLowerCase()}`, 5, 60 * 60);
    const result = await createUser({
      email: data.email,
      password: data.password,
      displayName: data.displayName,
    });

    if (!result.ok) {
      if (result.reason === "already-exists") {
        throw new Error("An account with that email already exists.");
      }
      if (result.reason === "weak-password") {
        throw new Error("Choose a password of at least 10 characters.");
      }
      throw new Error("Enter a valid email address.");
    }

    const token = await issueSessionFor(result.user);
    setCookie(SESSION_COOKIE, token, { ...COOKIE_OPTIONS, maxAge: SESSION_TTL_SECONDS });

    await issueVerificationCode({
      userId: result.user.id,
      email: result.user.email,
      limiter: authRateLimiter,
    });

    const verified = await readSession(token);
    return toPublicSession(verified);
  });

/**
 * Whether an email already has an account.
 *
 * Exposed because the sign-up form needs to say "that email is taken" before
 * the user picks a password. It is an enumeration surface by design — the
 * alternative is a worse experience — so it is rate-limit-shaped: it answers
 * only a boolean and never returns any account detail.
 */
export const emailIsRegistered = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    if (typeof data !== "object" || data === null) throw new Error("Missing email");
    const { email } = data as { email?: unknown };
    if (typeof email !== "string" || email.trim().length === 0) {
      throw new Error("Enter your email address.");
    }
    return { email };
  })
  .handler(async ({ data }): Promise<{ registered: boolean }> => {
    await enforceRateLimit(`email-availability:${data.email.trim().toLowerCase()}`, 20, 15 * 60);
    return { registered: (await findUserByEmail(data.email)) !== null };
  });

export const signOutServer = createServerFn({ method: "POST" }).handler(async (): Promise<void> => {
  deleteCookie(SESSION_COOKIE, { path: "/" });
});

/**
 * Read the signed-in account, or throw.
 *
 * Every mutating function below needs "who is this?" and must refuse when the
 * answer is nobody. Centralising it means a new endpoint cannot accidentally
 * skip the check: it either calls this or it has no user id to write with.
 */
async function requireUser() {
  const token = getCookie(SESSION_COOKIE);
  const verified = await readSession(token);
  if (!verified) throw new Error("You need to sign in to do that.");
  return verified.user;
}

/**
 * Save the artist's profile fields.
 *
 * This is the server half of what used to be `saveProfile` in the localStorage
 * provider. The account id comes from the signed cookie, never from the
 * request body, so an artist can only ever edit their own row.
 */
export const saveArtistProfile = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    if (typeof data !== "object" || data === null) throw new Error("Missing profile details");
    const { displayName, username, artistRole, city, genres } = data as Record<string, unknown>;

    const patch: ProfilePatch = {};

    if (displayName !== undefined) {
      if (typeof displayName !== "string") throw new Error("That artist name is not valid.");
      patch.displayName = displayName;
    }
    if (username !== undefined) {
      if (typeof username !== "string") throw new Error("That username is not valid.");
      patch.username = username;
    }
    if (artistRole !== undefined) {
      if (typeof artistRole !== "string") throw new Error("That role is not valid.");
      patch.artistRole = artistRole;
    }
    if (city !== undefined) {
      if (typeof city !== "string") throw new Error("That city is not valid.");
      patch.city = city;
    }
    if (genres !== undefined) {
      if (!Array.isArray(genres) || genres.some((g) => typeof g !== "string")) {
        throw new Error("That genre list is not valid.");
      }
      patch.genres = genres as string[];
    }

    return patch;
  })
  .handler(async ({ data }): Promise<PublicSession> => {
    const user = await requireUser();
    const result = await updateProfile(user.id, data);

    if (!result.ok) {
      if (result.reason === "username-taken") throw new Error("That username is already taken.");
      if (result.reason === "invalid-username") {
        throw new Error("Username must be 3\u201324 chars \u2014 letters, numbers, . or _");
      }
      throw new Error("Your account could not be found. Please sign in again.");
    }

    const token = getCookie(SESSION_COOKIE);
    return toPublicSession(await readSession(token));
  });

/**
 * Confirm the account's email with the server-issued, expiring, single-use code.
 */
export const verifyArtistEmail = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    if (typeof data !== "object" || data === null) throw new Error("Enter the verification code.");
    const code = (data as { code?: unknown }).code;
    if (typeof code !== "string" || !/^\d{6}$/.test(code))
      throw new Error("Enter the 6-digit verification code.");
    return { code };
  })
  .handler(async ({ data }): Promise<PublicSession> => {
    const user = await requireUser();
    await enforceRateLimit(`verification-attempt:${user.id}`, 10, 15 * 60);
    if (!(await confirmVerificationCode({ userId: user.id, code: data.code }))) {
      throw new Error("That code is invalid or expired. Request a new code and try again.");
    }
    const token = getCookie(SESSION_COOKIE);
    return toPublicSession(await readSession(token));
  });

/** Record that onboarding finished. */
export const completeArtistOnboarding = createServerFn({ method: "POST" }).handler(
  async (): Promise<PublicSession> => {
    const user = await requireUser();
    await markOnboarded(user.id);
    const token = getCookie(SESSION_COOKIE);
    return toPublicSession(await readSession(token));
  },
);

/**
 * Dev-only: read back the pending verification code.
 *
 * `readDevVerificationCode` returns null outside the local test-double setup
 * (production, or a configured email provider/Supabase), so this answers null
 * everywhere it would be a leak. The verify page shows the code only when a
 * real code is actually returned.
 */
export const peekDevVerificationCode = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ code: string | null }> => {
    const user = await requireUser();
    return { code: await readDevVerificationCode(user.id) };
  },
);
