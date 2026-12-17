import { Link, useNavigate } from "@tanstack/react-router";
import { ROOMS } from "@/config/environment/rooms";
import { RegistryRoomStage } from "./RegistryRoomStage";

/**
 * DistributionStage — Room 05, RADARMusic Distribution Services, as a
 * registry-driven GL stage.
 *
 * Thin adapter over `RegistryRoomStage`, exactly like RadarHubStage: every
 * visual, hotspot, destination and lighting value comes from
 * `ROOMS.distribution`. It borrows the single shared WebGLRenderer and the
 * host-owned rAF loop via RegistryRoomStage; it never constructs a renderer or
 * schedules frames.
 *
 * ACCESS: this component is only ever mounted by the /distribution route after
 * the server loader has verified the HttpOnly session cookie. It performs no
 * authorization of its own and must never be mounted on an unauthenticated
 * path — the route's `!session.authenticated` early return is the gate.
 *
 * B4: the GL room is a navigation layer, not a replacement for the studio's
 * working release-management surfaces. The workspace panel below keeps the
 * release submission, catalogue and account destinations reachable as real
 * application routes. Nothing here claims DSP delivery is live.
 */
export function DistributionStage() {
  const room = ROOMS.distribution;
  const navigate = useNavigate();
  const returnRoute = ROOMS[room.returnTo]?.route ?? "/";

  const workspace = room.destinations.filter((d) => d.kind === "internal" && d.to);

  return (
    <div className="fixed inset-0" data-testid="distribution-gl-stage" data-room-id={room.id}>
      <RegistryRoomStage roomId="distribution" />

      <nav
        aria-label="Distribution studio workspace"
        data-testid="distribution-workspace"
        className="fixed left-1/2 top-[calc(max(18px,env(safe-area-inset-top))+56px)] z-[31] w-[min(92vw,520px)] -translate-x-1/2 rounded-2xl border border-white/15 bg-black/60 p-3 text-white backdrop-blur-md"
      >
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/60">
          Studio workspace
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {workspace.map((dest) => (
            <Link
              key={dest.id}
              to={dest.to!}
              data-testid={`distribution-destination-${dest.id}`}
              className="inline-flex min-h-9 items-center rounded-full border border-white/20 bg-white/5 px-3 text-[11px] font-semibold text-white/90 transition-colors hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70"
            >
              {dest.label}
            </Link>
          ))}
          <Link
            to="/hub/orders"
            data-testid="distribution-destination-orders"
            className="inline-flex min-h-9 items-center rounded-full border border-white/20 bg-white/5 px-3 text-[11px] font-semibold text-white/90 transition-colors hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70"
          >
            Orders
          </Link>
          <Link
            to="/settings"
            data-testid="distribution-destination-account"
            className="inline-flex min-h-9 items-center rounded-full border border-white/20 bg-white/5 px-3 text-[11px] font-semibold text-white/90 transition-colors hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70"
          >
            Account
          </Link>
        </div>
        <p className="mt-2 text-[10px] leading-relaxed text-white/50">
          Release submission and catalogue management are foundation surfaces. DSP delivery and the
          RADARKit handoff are not live.
        </p>
      </nav>

      <button
        type="button"
        onClick={() => void navigate({ to: returnRoute })}
        data-testid="distribution-return-hallway"
        aria-label={`Return to ${ROOMS[room.returnTo]?.title ?? "the hallway"}`}
        className="fixed bottom-[calc(max(18px,env(safe-area-inset-bottom))+72px)] left-1/2 z-[31] -translate-x-1/2 rounded-full border border-white/20 bg-black/55 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/90 backdrop-blur-md transition-colors hover:bg-black/75 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70"
      >
        Return to hallway
      </button>
    </div>
  );
}
