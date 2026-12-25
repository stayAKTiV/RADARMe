import { createFileRoute, Link } from "@tanstack/react-router";
import { Activity, ShieldCheck, AlertTriangle, GitBranch, Wrench, Server } from "lucide-react";

import { getGuardianDashboard, type GuardianDashboardData } from "@/guardian/dashboard.functions";
import { Card } from "@/components/radar";

/**
 * Guardian Control Centre — /guardian
 * ===================================
 *
 * The operational dashboard. Every value shown comes from the live Guardian
 * runtime, the recorded regression baseline or the deployment configuration —
 * there are no fabricated statistics. Access is server-enforced: the loader
 * returns operational data only for a signed-in admin whose email is a
 * trusted owner identity.
 */

export const Route = createFileRoute("/guardian")({
  head: () => ({
    meta: [{ title: "Guardian Control Centre — RADARMe" }],
  }),
  loader: async (): Promise<GuardianDashboardData> => await getGuardianDashboard(),
  component: GuardianControlCentre,
});

function Section({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card className="p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-neutral-500">
        {icon}
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-neutral-800/40 py-1.5 text-sm last:border-none">
      <span className="text-neutral-500">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}

function Badge({ tone, children }: { tone: "ok" | "warn" | "bad"; children: React.ReactNode }) {
  const tones = {
    ok: "bg-emerald-950 text-emerald-300",
    warn: "bg-amber-950 text-amber-300",
    bad: "bg-red-950 text-red-300",
  } as const;
  return (
    <span className={`rounded px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>
  );
}

function severityTone(severity: string): "ok" | "warn" | "bad" {
  if (severity === "P0" || severity === "P1") return "bad";
  if (severity === "P2" || severity === "P3") return "warn";
  return "ok";
}

function GuardianControlCentre() {
  const data = Route.useLoaderData();

  if (!data.authorized) {
    return (
      <main className="mx-auto max-w-xl px-6 py-20 text-center">
        <ShieldCheck className="mx-auto size-10 text-neutral-600" />
        <h1 className="mt-4 text-lg font-semibold">Guardian Control Centre</h1>
        <p className="mt-2 text-sm text-neutral-500">
          {data.reason === "sign_in_required"
            ? "Sign in with a RADARMe owner account to view Guardian operations."
            : "Guardian operations are restricted to trusted owner accounts."}
        </p>
        <Link to="/" className="mt-6 inline-block text-sm text-neutral-400 underline">
          Return to the hallway
        </Link>
      </main>
    );
  }

  const runtime = data.runtime;
  const regression = data.regression;
  const integration = data.integration;

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-6 py-10">
      <header>
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <ShieldCheck className="size-5 text-emerald-400" />
          Guardian Control Centre
        </h1>
        <p className="mt-1 text-sm text-neutral-500">
          Live operational status of the RADARMe protection system. Every value below is read from
          the running Guardian runtime and its recorded evidence.
        </p>
      </header>

      {runtime && (
        <Section title="Guardian" icon={<Activity className="size-4" />}>
          <Row
            label="Runtime"
            value={
              runtime.running ? <Badge tone="ok">running</Badge> : <Badge tone="bad">stopped</Badge>
            }
          />
          <Row label="Permission level" value={runtime.permissionLevel} />
          <Row label="Active background jobs" value={runtime.activeJobs.length} />
          <Row label="Open tasks" value={runtime.openTasks} />
          <Row label="Open incidents" value={runtime.openIncidents} />
          {runtime.lastVerifiedCommit && (
            <Row label="Last verified commit" value={runtime.lastVerifiedCommit} />
          )}
          {runtime.lastSnapshotAt && (
            <Row label="Last state snapshot" value={runtime.lastSnapshotAt} />
          )}
          {runtime.lastHealth && (
            <Row
              label="Application health"
              value={
                runtime.lastHealth.healthy ? (
                  <Badge tone="ok">healthy</Badge>
                ) : (
                  <Badge tone={severityTone(runtime.lastHealth.worstSeverity)}>
                    worst {runtime.lastHealth.worstSeverity}:{" "}
                    {runtime.lastHealth.failingChecks.join(", ") || "failing checks"}
                  </Badge>
                )
              }
            />
          )}
        </Section>
      )}

      {regression && (
        <Section title="Regression" icon={<GitBranch className="size-4" />}>
          {regression.baselineCommit ? (
            <>
              <Row label="Baseline commit" value={regression.baselineCommit} />
              <Row label="Baseline recorded" value={regression.baselineRecordedAt ?? "—"} />
              <Row label="Baseline tests" value={regression.baselineTests} />
            </>
          ) : (
            <Row label="Baseline" value={<Badge tone="warn">not yet recorded</Badge>} />
          )}
          <Row
            label="Active waivers"
            value={
              regression.waivers.length === 0
                ? "none"
                : regression.waivers.map((waiver) => (
                    <div key={waiver.id} className="text-xs">
                      {waiver.test} (expires {waiver.expiresAt})
                    </div>
                  ))
            }
          />
        </Section>
      )}

      {data.incidents && (
        <Section title="Incidents" icon={<AlertTriangle className="size-4" />}>
          {data.incidents.length === 0 ? (
            <p className="text-sm text-neutral-500">No incidents recorded.</p>
          ) : (
            <ul className="space-y-2">
              {data.incidents.map((incident) => (
                <li key={incident.id} className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    <Badge tone={severityTone(incident.severity)}>{incident.severity}</Badge>{" "}
                    {incident.title}
                  </span>
                  <span className="text-neutral-500">{incident.state}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {data.tasks && (
        <Section title="Tasks" icon={<Wrench className="size-4" />}>
          {data.tasks.length === 0 ? (
            <p className="text-sm text-neutral-500">No tasks triaged.</p>
          ) : (
            <ul className="space-y-2">
              {data.tasks.slice(0, 10).map((task) => (
                <li key={task.id} className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    <Badge tone={severityTone(task.severity)}>{task.severity}</Badge>{" "}
                    {task.description}
                  </span>
                  <span className="text-neutral-500">{task.state}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {data.decisions && (
        <Section title="Recent decisions" icon={<Server className="size-4" />}>
          <ul className="space-y-1.5 text-xs">
            {data.decisions.map((decision, index) => (
              <li
                key={`${decision.at}-${index}`}
                className="flex items-baseline justify-between gap-3"
              >
                <span className="text-neutral-400">
                  {decision.at} · {decision.actor} · {decision.action} · {decision.subject}
                  {decision.detail ? ` — ${decision.detail}` : ""}
                </span>
                <span className="shrink-0 font-medium">{decision.outcome}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {integration && (
        <Section title="Infrastructure" icon={<Server className="size-4" />}>
          <Row
            label="Webhook secret"
            value={
              integration.webhookSecretConfigured ? (
                <Badge tone="ok">configured</Badge>
              ) : (
                <Badge tone="bad">missing — endpoint refuses deliveries</Badge>
              )
            }
          />
          <Row
            label="Owner identities"
            value={
              integration.ownerIdentitiesConfigured ? (
                <Badge tone="ok">configured</Badge>
              ) : (
                <Badge tone="bad">missing — no approvals possible</Badge>
              )
            }
          />
          <Row label="Webhook endpoint" value={integration.webhookEndpoint} />
        </Section>
      )}
    </main>
  );
}
