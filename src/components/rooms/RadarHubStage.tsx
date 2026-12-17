import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ROOMS } from "@/config/environment/rooms";
import { RegistryRoomStage } from "./RegistryRoomStage";

/**
 * RadarHubStage — Room 04, RADAR Hub, as a registry-driven GL stage.
 *
 * This is deliberately a thin adapter, not a second room implementation:
 * every visual, hotspot, destination and lighting value comes from
 * `ROOMS.radarhub` through `RegistryRoomStage`. The stage adds only the
 * room-level affordances the Hub needs on top of the shared shell:
 *
 *   - a visible "Return to hallway" control (the registry's `returnTo`),
 *   - Escape-to-return, which RegistryRoomStage also honours,
 *   - a stable test handle for the Hub mount.
 *
 * It borrows the single shared WebGLRenderer and the host-owned rAF loop via
 * RegistryRoomStage; it never constructs a renderer or schedules frames.
 */
export function RadarHubStage() {
  const room = ROOMS.radarhub;
  const navigate = useNavigate();
  const returnRoute = ROOMS[room.returnTo]?.route ?? "/";

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const target = e.target as HTMLElement | null;
      if (
        target?.isContentEditable ||
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      )
        return;
      e.preventDefault();
      void navigate({ to: returnRoute });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate, returnRoute]);

  return (
    <div className="fixed inset-0" data-testid="radarhub-gl-stage" data-room-id={room.id}>
      <RegistryRoomStage roomId="radarhub" />
      <button
        type="button"
        onClick={() => void navigate({ to: returnRoute })}
        data-testid="radarhub-return-hallway"
        aria-label={`Return to ${ROOMS[room.returnTo]?.title ?? "the hallway"}`}
        className="fixed bottom-[calc(max(18px,env(safe-area-inset-bottom))+72px)] left-1/2 z-[31] -translate-x-1/2 rounded-full border border-white/20 bg-black/55 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/90 backdrop-blur-md transition-colors hover:bg-black/75 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70"
      >
        Return to hallway
      </button>
    </div>
  );
}
