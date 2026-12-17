import "@tanstack/react-start/server-only";

/**
 * RADAR Wallet persistence.
 * =========================
 *
 * Uses the same durable-file pattern as the Node user store: an in-memory
 * index written through to a single JSON file (atomic temp-file + rename).
 * On Cloudflare Workers there is no filesystem; the store fails closed with a
 * clear error until a D1/Supabase adapter is wired (documented in the PR).
 *
 * Every mutation runs through `mutate()`, which serialises writes in-process
 * and persists before returning, so a debit and its order are written together.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { emptyWalletData, type WalletData } from "./wallet.core";

function dataFilePath(): string {
  const fromEnv = process.env.RADARME_WALLET_DB_PATH?.trim();
  if (fromEnv) return resolve(fromEnv);
  const dir = process.env.RADARME_DATA_DIR?.trim() || join(process.cwd(), ".data");
  return resolve(join(dir, "wallet.json"));
}

let cache: WalletData | null = null;
let cachePath: string | null = null;
let queue: Promise<unknown> = Promise.resolve();

function load(): WalletData {
  const path = dataFilePath();
  if (cache && cachePath === path) return cache;
  if (existsSync(path)) {
    try {
      const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<WalletData>;
      cache = {
        entries: Array.isArray(parsed.entries) ? parsed.entries : [],
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
        checkouts: Array.isArray(parsed.checkouts) ? parsed.checkouts : [],
      };
    } catch {
      cache = emptyWalletData();
    }
  } else {
    cache = emptyWalletData();
  }
  cachePath = path;
  return cache;
}

function persist(data: WalletData): void {
  const path = dataFilePath();
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  renameSync(tmp, path);
}

/** Read-only snapshot. */
export function readWallet(): WalletData {
  return load();
}

/**
 * Serialised read-modify-write. The callback mutates the data object and may
 * return a value; the data is persisted before the promise resolves. If the
 * callback throws, nothing is persisted.
 */
export function mutateWallet<T>(fn: (data: WalletData) => T): Promise<T> {
  const run = queue.then(() => {
    const data = load();
    const snapshot = JSON.stringify(data);
    try {
      const result = fn(data);
      persist(data);
      return result;
    } catch (err) {
      // Roll back the in-memory object to the pre-mutation snapshot.
      const restored = JSON.parse(snapshot) as WalletData;
      cache = restored;
      throw err;
    }
  });
  queue = run.catch(() => undefined);
  return run;
}
