import "@tanstack/react-start/server-only";

import {
  isValidEmail,
  isValidUsername,
  newUserRow,
  normaliseEmail,
  toPublic,
  type CreateUserInput,
  type CreateUserResult,
  type ProfilePatch,
  type PublicUser,
  type UpdateProfileResult,
  type UserRow,
  type UserStore,
} from "./users.core";
import { hashPassword, isPasswordHash, verifyAgainstDummy, verifyPassword } from "./password";

const USERS_TABLE = "users";

type SupabaseUserRow = {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  role: "artist" | "admin";
  created_at: string;
  updated_at: string;
  username: string | null;
  artist_role: string;
  city: string;
  genres: unknown;
  onboarded_at: string | null;
  email_verified: boolean;
};

type SupabaseConfig = {
  url: string;
  serviceRoleKey: string;
  fetchImpl?: typeof fetch;
};

class SupabaseStoreError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "SupabaseStoreError";
  }
}

function requireConfig(config?: Partial<SupabaseConfig>): SupabaseConfig {
  const processEnv = typeof process !== "undefined" ? process.env : undefined;
  const url = config?.url?.trim() || processEnv?.SUPABASE_URL?.trim();
  const serviceRoleKey =
    config?.serviceRoleKey?.trim() || processEnv?.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) {
    throw new Error(
      "[RADARMe] Supabase requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the server environment.",
    );
  }
  const isLoopback = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url);
  if (!/^https:\/\//.test(url) && !isLoopback) {
    throw new Error("[RADARMe] SUPABASE_URL must use https (http is allowed only for loopback).");
  }
  return { url: url.replace(/\/$/, ""), serviceRoleKey, fetchImpl: config?.fetchImpl };
}

function fromSupabaseRow(row: SupabaseUserRow): UserRow {
  return {
    id: row.id,
    email: row.email,
    password_hash: row.password_hash,
    display_name: row.display_name,
    role: row.role,
    created_at: Date.parse(row.created_at),
    updated_at: Date.parse(row.updated_at),
    username: row.username ?? null,
    artist_role: row.artist_role ?? "",
    city: row.city ?? "",
    genres: JSON.stringify(
      Array.isArray(row.genres)
        ? row.genres.filter((genre): genre is string => typeof genre === "string").slice(0, 20)
        : [],
    ),
    onboarded_at: row.onboarded_at ? Date.parse(row.onboarded_at) : null,
    email_verified: row.email_verified ? 1 : 0,
  };
}

function toSupabaseRow(row: UserRow): Omit<SupabaseUserRow, "created_at" | "updated_at"> & {
  created_at: string;
  updated_at: string;
} {
  let genres: unknown = [];
  try {
    const parsed: unknown = JSON.parse(row.genres);
    if (Array.isArray(parsed)) genres = parsed.filter((genre) => typeof genre === "string");
  } catch {
    genres = [];
  }
  return {
    id: row.id,
    email: row.email,
    password_hash: row.password_hash,
    display_name: row.display_name,
    role: row.role,
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
    username: row.username,
    artist_role: row.artist_role,
    city: row.city,
    genres,
    onboarded_at: row.onboarded_at ? new Date(row.onboarded_at).toISOString() : null,
    email_verified: row.email_verified === 1,
  };
}

function isUniqueViolation(error: SupabaseStoreError): boolean {
  return error.status === 409 || error.code === "23505";
}

export function createSupabaseStore(config?: Partial<SupabaseConfig>): UserStore {
  const resolved = requireConfig(config);
  const fetchImpl = resolved.fetchImpl ?? fetch;

  async function request<T>(
    path: string,
    init: RequestInit = {},
    options: { allowEmpty?: boolean } = {},
  ): Promise<T | null> {
    const response = await fetchImpl(`${resolved.url}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: resolved.serviceRoleKey,
        Authorization: `Bearer ${resolved.serviceRoleKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });
    const text = await response.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    if (!response.ok) {
      const errorBody = body as { message?: string; hint?: string; code?: string } | null;
      const detail = errorBody?.message || (typeof body === "string" ? body : response.statusText);
      throw new SupabaseStoreError(
        `[RADARMe] Supabase request failed (${response.status}): ${detail}${errorBody?.hint ? ` (${errorBody.hint})` : ""}`,
        response.status,
        errorBody?.code,
      );
    }
    if (!text && options.allowEmpty) return null;
    return body as T;
  }

  async function findRowByFilter(column: string, expression: string): Promise<UserRow | null> {
    const params = new URLSearchParams({ select: "*", limit: "1" });
    params.set(column, expression);
    const rows = await request<SupabaseUserRow[]>(`${USERS_TABLE}?${params}`);
    return rows?.[0] ? fromSupabaseRow(rows[0]) : null;
  }

  async function createFromRow(row: UserRow): Promise<CreateUserResult> {
    try {
      await request<SupabaseUserRow[]>(USERS_TABLE, {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify(toSupabaseRow(row)),
      });
    } catch (error) {
      if (error instanceof SupabaseStoreError && isUniqueViolation(error)) {
        return { ok: false, reason: "already-exists" };
      }
      throw error;
    }
    return { ok: true, user: toPublic(row) };
  }

  async function patchUser(
    userId: string,
    patch: Record<string, unknown>,
  ): Promise<UserRow | null> {
    const params = new URLSearchParams({ id: `eq.${userId}`, select: "*", limit: "1" });
    const rows = await request<SupabaseUserRow[]>(`${USERS_TABLE}?${params}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(patch),
    });
    return rows?.[0] ? fromSupabaseRow(rows[0]) : null;
  }

  return {
    async findUserByEmail(email: string): Promise<PublicUser | null> {
      const row = await findRowByFilter("email", `eq.${normaliseEmail(email)}`);
      return row ? toPublic(row) : null;
    },

    async findUserById(id: string): Promise<PublicUser | null> {
      const row = await findRowByFilter("id", `eq.${id}`);
      return row ? toPublic(row) : null;
    },

    async countUsers(): Promise<number> {
      const params = new URLSearchParams({ select: "id", limit: "1" });
      const response = await fetchImpl(`${resolved.url}/rest/v1/${USERS_TABLE}?${params}`, {
        method: "GET",
        headers: {
          apikey: resolved.serviceRoleKey,
          Authorization: `Bearer ${resolved.serviceRoleKey}`,
          Accept: "application/json",
          Prefer: "count=exact",
          Range: "0-0",
        },
      });
      if (!response.ok) {
        throw new SupabaseStoreError(
          `[RADARMe] Supabase count failed (${response.status}): ${response.statusText}`,
          response.status,
        );
      }
      const range = response.headers.get("content-range");
      const total = range?.match(/\/([0-9]+)$/)?.[1];
      if (total === undefined) {
        throw new Error("[RADARMe] Supabase count response did not include Content-Range.");
      }
      return Number(total);
    },

    async createUser(input: CreateUserInput): Promise<CreateUserResult> {
      const email = normaliseEmail(input.email);
      if (!isValidEmail(email)) return { ok: false, reason: "invalid-email" };
      if (input.password.length < 10) return { ok: false, reason: "weak-password" };
      return createFromRow(
        newUserRow({
          email,
          passwordHash: hashPassword(input.password),
          displayName: input.displayName,
          role: input.role,
        }),
      );
    },

    async createUserWithHash(input): Promise<CreateUserResult> {
      const email = normaliseEmail(input.email);
      if (!isValidEmail(email)) return { ok: false, reason: "invalid-email" };
      if (!isPasswordHash(input.passwordHash)) return { ok: false, reason: "weak-password" };
      return createFromRow(
        newUserRow({
          email,
          passwordHash: input.passwordHash,
          displayName: input.displayName,
          role: input.role,
        }),
      );
    },

    async authenticate(email, password) {
      const row = await findRowByFilter("email", `eq.${normaliseEmail(email)}`);
      if (!row) {
        verifyAgainstDummy(password);
        return null;
      }
      return verifyPassword(password, row.password_hash) ? toPublic(row) : null;
    },

    async setPassword(userId, password) {
      if (password.length < 10) return false;
      const updated = await patchUser(userId, { password_hash: hashPassword(password) });
      return Boolean(updated);
    },

    async updateProfile(userId, patch: ProfilePatch): Promise<UpdateProfileResult> {
      const update: Record<string, unknown> = {};
      if (patch.displayName !== undefined) {
        const displayName = patch.displayName.trim();
        if (displayName.length < 2) return { ok: false, reason: "invalid-username" };
        update.display_name = displayName.slice(0, 80);
      }
      if (patch.username !== undefined) {
        const username = patch.username.trim().toLowerCase();
        if (!isValidUsername(username)) return { ok: false, reason: "invalid-username" };
        update.username = username;
      }
      if (patch.artistRole !== undefined) update.artist_role = patch.artistRole.trim().slice(0, 40);
      if (patch.city !== undefined) update.city = patch.city.trim().slice(0, 80);
      if (patch.genres !== undefined) {
        update.genres = patch.genres.filter((genre) => typeof genre === "string").slice(0, 20);
      }
      if (Object.keys(update).length === 0) {
        const current = await findRowByFilter("id", `eq.${userId}`);
        return current ? { ok: true, user: toPublic(current) } : { ok: false, reason: "not-found" };
      }
      try {
        const updated = await patchUser(userId, update);
        return updated ? { ok: true, user: toPublic(updated) } : { ok: false, reason: "not-found" };
      } catch (error) {
        if (error instanceof SupabaseStoreError && isUniqueViolation(error)) {
          return { ok: false, reason: "username-taken" };
        }
        throw error;
      }
    },

    async markEmailVerified(userId) {
      return Boolean(await patchUser(userId, { email_verified: true }));
    },

    async markOnboarded(userId) {
      return Boolean(await patchUser(userId, { onboarded_at: new Date().toISOString() }));
    },
  };
}

export function hasSupabaseServerConfig(
  env: Record<string, unknown> = typeof process !== "undefined" ? process.env : {},
): boolean {
  return (
    typeof env.SUPABASE_URL === "string" &&
    env.SUPABASE_URL.trim().length > 0 &&
    typeof env.SUPABASE_SERVICE_ROLE_KEY === "string" &&
    env.SUPABASE_SERVICE_ROLE_KEY.trim().length > 0
  );
}
