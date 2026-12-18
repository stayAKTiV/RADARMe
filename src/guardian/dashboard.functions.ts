/**
 * RADARMe — Guardian Control Centre data (server functions)
 * =========================================================
 *
 * The only route into live Guardian operational data for the dashboard.
 * Every metric comes from a real source: the running Guardian runtime (tasks,
 * incidents, audit, event log), the regression baseline file, and the
 * deployment configuration. Nothing is fabricated: when a signal has no
 * source in this deployment the response says so explicitly.
 *
 * Access is server-enforced three ways: a valid signed session cookie, the
 * `admin` role re-read from the users table, and the session email being a
 * trusted owner identity (`GUARDIAN_OWNER_IDENTITIES`). Everyone else gets
 * `authorized: false` and no operational data.
 */

import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";

import { readSession, SESSION_COOKIE } from "@/lib/session.server";
import {
  getGuardianRuntime,
  readOwnerDirectory,
  readPermissionLevel,
} from "./runtime.singleton.server";

export interface GuardianDashboardData {
  authorized: boolean;
  reason?: "sign_in_required" | "owner_role_required";
  runtime?: {
    running: boolean;
    permissionLevel: string;
    activeJobs: string[];
    openIncidents: number;
    openTasks: number;
    lastSnapshotAt?: string;
    lastVerifiedCommit?: string;
    lastHealth?: {
      healthy: boolean;
      worstSeverity: string;
      failingChecks: string[];
    };
  };
  tasks?: Array<{
    id: string;
    description: string;
    severity: string;
    state: string;
    requiredPermission: string;
    updatedAt: string;
  }>;
  incidents?: Array<{
    id: string;
    title: string;
    severity: string;
    state: string;
    openedAt: string;
  }>;
  decisions?: Array<{
    at: string;
    actor: string;
    action: string;
    subject: string;
    outcome: string;
    detail?: string;
  }>;
  regression?: {
    baselineCommit?: string;
    baselineRecordedAt?: string;
    baselineTests: number;
    waivers: Array<{ id: string; test: string; expiresAt: string }>;
  };
  integration?: {
    webhookSecretConfigured: boolean;
    ownerIdentitiesConfigured: boolean;
    permissionLevelConfigured: string;
    webhookEndpoint: string;
  };
}

export const getGuardianDashboard = createServerFn({ method: "GET" }).handler(
  async (): Promise<GuardianDashboardData> => {
    const token = getCookie(SESSION_COOKIE);
    const verified = token ? await readSession(token) : undefined;
    if (!verified) {
      return { authorized: false, reason: "sign_in_required" };
    }
    const owners = readOwnerDirectory(process.env);
    if (
      verified.user.role !== "admin" ||
      !verified.user.email ||
      !owners.isTrustedOwner(verified.user.email)
    ) {
      return { authorized: false, reason: "owner_role_required" };
    }

    const runtime = await getGuardianRuntime();
    const status = runtime.status();
    const baseline = runtime.regression.getBaseline();
    const health = status.lastHealth;

    return {
      authorized: true,
      runtime: {
        running: status.running,
        permissionLevel: status.permissionLevel,
        activeJobs: status.activeJobs,
        openIncidents: status.openIncidents,
        openTasks: status.openTasks,
        ...(status.lastSnapshotAt !== undefined ? { lastSnapshotAt: status.lastSnapshotAt } : {}),
        ...(status.lastVerifiedCommit !== undefined
          ? { lastVerifiedCommit: status.lastVerifiedCommit }
          : {}),
        ...(health !== undefined
          ? {
              lastHealth: {
                healthy: health.healthy,
                worstSeverity: health.worstSeverity,
                failingChecks: health.responses.map((response) => response.check),
              },
            }
          : {}),
      },
      tasks: runtime.core.orchestrator
        .list()
        .slice(-25)
        .reverse()
        .map((task) => ({
          id: task.id,
          description: task.description,
          severity: task.severity,
          state: task.state,
          requiredPermission: task.requiredPermission,
          updatedAt: task.updatedAt,
        })),
      incidents: runtime.incidents
        .list()
        .slice(-25)
        .reverse()
        .map((incident) => ({
          id: incident.id,
          title: incident.title,
          severity: incident.severity,
          state: incident.state,
          openedAt: incident.openedAt,
        })),
      decisions: runtime.core.audit
        .snapshot()
        .slice(-20)
        .reverse()
        .map((entry) => ({
          at: entry.at,
          actor: entry.actor,
          action: entry.action,
          subject: entry.subject,
          outcome: entry.outcome,
          ...(entry.detail !== undefined ? { detail: entry.detail } : {}),
        })),
      regression: {
        ...(baseline !== undefined
          ? { baselineCommit: baseline.commit, baselineRecordedAt: baseline.recordedAt }
          : {}),
        baselineTests: baseline?.results.length ?? 0,
        waivers: runtime.regression.listWaivers().map((waiver) => ({
          id: waiver.id,
          test: waiver.test,
          expiresAt: waiver.expiresAt,
        })),
      },
      integration: {
        webhookSecretConfigured: Boolean(process.env.GUARDIAN_WEBHOOK_SECRET),
        ownerIdentitiesConfigured: (process.env.GUARDIAN_OWNER_IDENTITIES ?? "").trim().length > 0,
        permissionLevelConfigured: readPermissionLevel(process.env),
        webhookEndpoint: "/api/guardian/webhook",
      },
    };
  },
);
