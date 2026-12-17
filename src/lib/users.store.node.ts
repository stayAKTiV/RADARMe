/**
 * User store — durable file-backed Node store.
 * ===========================================
 *
 * Implements the full `UserStore` contract on Node without native addons by
 * keeping the live index in memory and writing every acknowledged mutation
 * through to a single JSON file (atomic temp-file + rename + fsync).
 *
 * This is the production persistence path for the Render Node service
 * (radarme.onrender.com), where there is no D1 binding. Durability across
 * restarts requires the file to live on a persistent disk: point
 * `RADARME_DB_PATH` (a full file path) or `RADARME_DATA_DIR` (a directory;
 * `users.json` is used inside it) at the mounted volume. The default
 * `<cwd>/.data/users.json` is durable across restarts on the same machine
 * but is lost on ephemeral filesystems.
 *
 * Multiple instances converge through a cheap stat check before each
 * operation: when another instance has written the file since our last read,
 * it is reloaded. Concurrent writers are last-write-wins per file; the UNIQUE
 * guarantees are re-checked against the freshly loaded state, so two
 * instances can still race the same email or handle — the accepted risk for
 * a single-file store, recorded in DEVELOPMENT_STATE.md.
 */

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

import { hashPassword, isPasswordHash, verifyPassword, verifyAgainstDummy } from "./password";

import {
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
  openSync,
  fsyncSync,
  closeSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

/** Resolve the backing file path once per process. */
function dbFilePath(): string {
  const fromEnv = process.env.RADARME_DB_PATH?.trim();
  if (fromEnv) return resolve(fromEnv);
  const dir = process.env.RADARME_DATA_DIR?.trim() || join(process.cwd(), ".data");
  return resolve(join(dir, "users.json"));
}

const rowsById = new Map<string, UserRow>();
const idByEmail = new Map<string, string>();
const idByUsername = new Map<string, string>();

let loadedPath: string | null = null;
let lastSeenMtimeMs = 0;
let lastSeenSize = 0;

interface PersistedUser {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  role: string;
  created_at: number;
  updated_at: number;
  username: string | null;
  artist_role: string;
  city: string;
  genres: string;
  onboarded_at: number | null;
  email_verified: number;
}

function isPersistedUser(value: unknown): value is PersistedUser {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === "string" &&
    typeof row.email === "string" &&
    typeof row.password_hash === "string" &&
    typeof row.created_at === "number" &&
    typeof row.updated_at === "number" &&
    (row.role === "artist" || row.role === "admin")
  );
}

function indexRow(row: UserRow): void {
  rowsById.set(row.id, row);
  idByEmail.set(normaliseEmail(row.email), row.id);
  if (row.username) idByUsername.set(row.username, row.id);
}

function clearIndex(): void {
  rowsById.clear();
  idByEmail.clear();
  idByUsername.clear();
}

function noteFileState(path: string): void {
  try {
    const stats = statSync(path);
    lastSeenMtimeMs = stats.mtimeMs;
    lastSeenSize = stats.size;
  } catch {
    lastSeenMtimeMs = 0;
    lastSeenSize = 0;
  }
}

/** Load the backing file into the index (once per path, or after an external write). */
function loadIfStale(): void {
  const path = dbFilePath();
  if (loadedPath !== path) {
    loadedPath = path;
    clearIndex();
    readRowsFromDisk(path);
    return;
  }
  try {
    const stats = statSync(path);
    if (stats.mtimeMs === lastSeenMtimeMs && stats.size === lastSeenSize) return;
    clearIndex();
    readRowsFromDisk(path);
  } catch {
    // The file disappeared (fresh volume or manual cleanup): start empty.
    if (rowsById.size > 0 || idByEmail.size > 0) {
      clearIndex();
      noteFileState(path);
    }
  }
}

function readRowsFromDisk(path: string): void {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    noteFileState(path);
    return;
  }
  noteFileState(path);
  if (!raw.trim()) return;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // A corrupt file must never take the service down: park it and start
    // empty so the operator still has the damaged copy to recover from.
    try {
      renameSync(path, `${path}.corrupt-${Date.now()}`);
    } catch {
      /* ignore — the next write replaces it */
    }
    return;
  }

  if (!Array.isArray(parsed)) return;
  for (const entry of parsed) {
    if (!isPersistedUser(entry)) continue;
    const row = entry as unknown as UserRow;
    // Never let a duplicate file entry shadow an existing row.
    if (rowsById.has(row.id)) continue;
    indexRow(row);
  }
}

/**
 * Atomic, durable write: temp file in the same directory, fsync, rename over
 * the target. A crash mid-write leaves the previous file intact.
 */
function persist(): void {
  const path = dbFilePath();
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  const payload = JSON.stringify([...rowsById.values()], null, 2);
  const fd = openSync(tmp, "w", 0o600);
  try {
    writeFileSync(fd, payload, "utf8");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, path);
  noteFileState(path);
}

export function closeDb(): void {
  clearIndex();
  loadedPath = null;
  lastSeenMtimeMs = 0;
  lastSeenSize = 0;
}

/** Test-only helper to simulate a corrupt JSON field in storage. */
export function corruptUserGenresForTest(userId: string, rawGenres: string): void {
  const row = rowsById.get(userId);
  if (row) {
    row.genres = rawGenres;
  }
}

export function createNodeStore(): UserStore {
  loadIfStale();

  async function createFromRow(row: UserRow): Promise<CreateUserResult> {
    loadIfStale();
    const emailKey = normaliseEmail(row.email);
    if (idByEmail.has(emailKey)) {
      return { ok: false, reason: "already-exists" };
    }
    const stored: UserRow = { ...row };
    indexRow(stored);
    try {
      persist();
    } catch (cause) {
      indexRollback(stored);
      throw cause;
    }
    return { ok: true, user: toPublic(stored) };
  }

  /** Undo an in-memory insert whose write-through failed, so memory matches disk. */
  function indexRollback(stored: UserRow): void {
    rowsById.delete(stored.id);
    const emailKey = normaliseEmail(stored.email);
    if (idByEmail.get(emailKey) === stored.id) idByEmail.delete(emailKey);
    if (stored.username && idByUsername.get(stored.username) === stored.id) {
      idByUsername.delete(stored.username);
    }
  }

  async function findUserByEmail(email: string): Promise<PublicUser | null> {
    loadIfStale();
    const id = idByEmail.get(normaliseEmail(email));
    if (!id) return null;
    const row = rowsById.get(id);
    return row ? toPublic(row) : null;
  }

  async function findUserById(id: string): Promise<PublicUser | null> {
    loadIfStale();
    const row = rowsById.get(id);
    return row ? toPublic(row) : null;
  }

  function mutateRow(userId: string, mutate: (row: UserRow) => boolean): Promise<boolean> {
    return (async () => {
      loadIfStale();
      const row = rowsById.get(userId);
      if (!row) return false;
      const snapshot = { ...row };
      if (!mutate(row)) return false;
      try {
        persist();
      } catch (cause) {
        Object.assign(row, snapshot);
        throw cause;
      }
      return true;
    })();
  }

  return {
    findUserByEmail,
    findUserById,

    async countUsers() {
      loadIfStale();
      return rowsById.size;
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

    /**
     * Check an email/password pair.
     *
     * An unknown email still pays a full scrypt verification, so response time
     * does not reveal whether the account exists.
     */
    async authenticate(email, password) {
      loadIfStale();
      const id = idByEmail.get(normaliseEmail(email));
      const row = id ? rowsById.get(id) : undefined;
      if (!row) {
        verifyAgainstDummy(password);
        return null;
      }
      if (!verifyPassword(password, row.password_hash)) return null;
      return toPublic(row);
    },

    async setPassword(userId, password) {
      if (password.length < 10) return false;
      return mutateRow(userId, (row) => {
        row.password_hash = hashPassword(password);
        row.updated_at = Date.now();
        return true;
      });
    },

    /**
     * Update the artist's own profile fields.
     *
     * Only the fields present in `patch` are written, so the two onboarding
     * steps can each save their own half without clobbering the other.
     * Uniqueness of the handle is enforced against the freshly loaded index;
     * a cross-instance race surfaces as a clean "taken" answer on the next
     * load rather than a 500.
     */
    async updateProfile(userId, patch: ProfilePatch): Promise<UpdateProfileResult> {
      loadIfStale();
      const row = rowsById.get(userId);
      if (!row) return { ok: false, reason: "not-found" };

      let nextDisplayName = row.display_name;
      let nextUsername = row.username;
      let nextArtistRole = row.artist_role;
      let nextCity = row.city;
      let nextGenres = row.genres;
      let changed = false;

      if (patch.displayName !== undefined) {
        const name = patch.displayName.trim();
        if (name.length < 2) return { ok: false, reason: "invalid-username" };
        nextDisplayName = name.slice(0, 80);
        changed = true;
      }

      if (patch.username !== undefined) {
        const handle = patch.username.trim().toLowerCase();
        if (!isValidUsername(handle)) return { ok: false, reason: "invalid-username" };
        const existingOwner = idByUsername.get(handle);
        if (existingOwner && existingOwner !== userId) {
          return { ok: false, reason: "username-taken" };
        }
        nextUsername = handle;
        changed = true;
      }

      if (patch.artistRole !== undefined) {
        nextArtistRole = patch.artistRole.trim().slice(0, 40);
        changed = true;
      }

      if (patch.city !== undefined) {
        nextCity = patch.city.trim().slice(0, 80);
        changed = true;
      }

      if (patch.genres !== undefined) {
        nextGenres = JSON.stringify(patch.genres.filter((g) => typeof g === "string").slice(0, 20));
        changed = true;
      }

      if (!changed) {
        return { ok: true, user: toPublic(row) };
      }

      const previousUsername = row.username;
      const ok = await mutateRow(userId, (target) => {
        target.display_name = nextDisplayName;
        target.username = nextUsername;
        target.artist_role = nextArtistRole;
        target.city = nextCity;
        target.genres = nextGenres;
        target.updated_at = Date.now();
        return true;
      });
      if (!ok) return { ok: false, reason: "not-found" };

      if (previousUsername && previousUsername !== nextUsername) {
        idByUsername.delete(previousUsername);
      }
      if (nextUsername) {
        idByUsername.set(nextUsername, userId);
      }

      const updated = rowsById.get(userId);
      return updated ? { ok: true, user: toPublic(updated) } : { ok: false, reason: "not-found" };
    },

    async markEmailVerified(userId) {
      return mutateRow(userId, (row) => {
        row.email_verified = 1;
        row.updated_at = Date.now();
        return true;
      });
    },

    async markOnboarded(userId) {
      const now = Date.now();
      return mutateRow(userId, (row) => {
        row.onboarded_at = now;
        row.updated_at = now;
        return true;
      });
    },
  };
}
