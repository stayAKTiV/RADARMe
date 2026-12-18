import "@tanstack/react-start/server-only";

/**
 * Cloudflare Turnstile verification for auth endpoints.
 *
 * Free, and runs at the edge before the Worker's auth handler does any scrypt
 * work. When TURNSTILE_SECRET_KEY is not configured the check is skipped so
 * local dev and the contract tests keep working; production should set it.
 */
export async function verifyTurnstileToken(
  token: string | undefined,
  remoteIp?: string,
): Promise<{ ok: boolean; skipped?: boolean }> {
  const secret =
    (typeof process !== "undefined" ? process.env?.TURNSTILE_SECRET_KEY?.trim() : undefined) ||
    (globalThis as { __env__?: Record<string, unknown> }).__env__?.TURNSTILE_SECRET_KEY;

  if (typeof secret !== "string" || secret.length === 0) {
    return { ok: true, skipped: true };
  }
  if (typeof token !== "string" || token.length === 0) {
    return { ok: false };
  }

  try {
    const body = new URLSearchParams({ secret, response: token });
    if (remoteIp) body.set("remoteip", remoteIp);
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(4_000),
    });
    const result = (await response.json()) as { success?: boolean };
    return { ok: result.success === true };
  } catch {
    return { ok: false };
  }
}
