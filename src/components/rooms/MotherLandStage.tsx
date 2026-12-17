import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ROOMS } from "@/config/environment/rooms";
import { RegistryRoomStage } from "./RegistryRoomStage";

/**
 * MotherLandStage — Room 06, MotherLand, as a registry-driven GL stage.
 *
 * Thin adapter over `RegistryRoomStage`, exactly like RadarHubStage and
 * DistributionStage: every visual, hotspot, destination and lighting value
 * comes from `ROOMS.motherland`. It borrows the single shared WebGLRenderer
 * and the host-owned rAF loop via RegistryRoomStage; it never constructs a
 * renderer or schedules frames.
 */
export function MotherLandStage() {
  const room = ROOMS.motherland;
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
    <div
      className="fixed inset-0"
      data-testid="motherland-gl-stage"
      data-room-id={room.id}
      data-accent={room.accentHex}
    >
      <RegistryRoomStage roomId="motherland" />
      <button
        type="button"
        onClick={() => void navigate({ to: returnRoute })}
        data-testid="motherland-return-hallway"
        aria-label={`Return to ${ROOMS[room.returnTo]?.title ?? "the hallway"}`}
        className="fixed bottom-[calc(max(18px,env(safe-area-inset-bottom))+72px)] left-1/2 z-[31] -translate-x-1/2 rounded-full border border-white/20 bg-black/55 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/90 backdrop-blur-md transition-colors hover:bg-black/75 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70"
      >
        Return to hallway
      </button>
    </div>
  );
}
