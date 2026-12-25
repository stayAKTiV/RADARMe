/**
 * RADARMe — Guardian Bounded Execution
 * ====================================
 *
 * Every tool or agent Guardian runs is wrapped here: bounded attempts, a
 * classification of the final failure, and no infinite loops. The delay
 * between attempts is injectable so tests never sleep.
 */

export interface RetryOptions {
  maxAttempts: number;
  /** Injected delay between attempts. Defaults to no delay (tests, workers). */
  delayMs?: () => Promise<void> | void;
  /** Retry only on errors matching these classes; others fail immediately. */
  retryOn?: (error: unknown) => boolean;
}

export type ExecutionResult<T> =
  | { ok: true; value: T; attempts: number }
  | { ok: false; attempts: number; errorClass: string; lastError: unknown };

function errorClass(error: unknown): string {
  if (error instanceof Error) return error.name;
  return typeof error === "object" && error !== null
    ? ((error as { code?: string }).code ?? "UnknownError")
    : "UnknownError";
}

export async function withBoundedRetries<T>(
  operation: () => Promise<T>,
  options: RetryOptions,
): Promise<ExecutionResult<T>> {
  const maxAttempts = Math.max(1, Math.min(options.maxAttempts, 10));
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const value = await operation();
      return { ok: true, value, attempts: attempt };
    } catch (error) {
      lastError = error;
      if (options.retryOn && !options.retryOn(error)) {
        return { ok: false, attempts: attempt, errorClass: errorClass(error), lastError };
      }
      if (attempt < maxAttempts) {
        await options.delayMs?.();
      }
    }
  }
  return {
    ok: false,
    attempts: maxAttempts,
    errorClass: errorClass(lastError),
    lastError,
  };
}
