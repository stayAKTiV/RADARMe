import { useRef, useState } from "react";
import { RADAR_COIN_DATA_URI } from "./coinAsset";

/**
 * RADAR Coin — live banner component.
 * ===================================
 *
 * Uses the official RADAR Coin artwork (embedded data URI, coinAsset.ts).
 * Reacts to pointer/touch: tilts toward the pointer, lifts on press, and
 * emits a short electric pulse on tap. Respects prefers-reduced-motion.
 */
export function CoinBanner({ onTap }: { onTap?: () => void }) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [pressed, setPressed] = useState(false);
  const [pulse, setPulse] = useState(0);

  function handleMove(e: React.PointerEvent<HTMLButtonElement>) {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    setTilt({ x: -py * 18, y: px * 22 });
  }

  function handleLeave() {
    setTilt({ x: 0, y: 0 });
    setPressed(false);
  }

  function handleTap() {
    setPulse((p) => p + 1);
    onTap?.();
  }

  return (
    <div className="relative flex flex-col items-center justify-center py-2">
      {/* icy halo */}
      <div
        aria-hidden
        className="pointer-events-none absolute h-44 w-44 rounded-full opacity-70 blur-2xl"
        style={{
          background:
            "radial-gradient(circle, rgba(186,230,253,0.35), rgba(125,211,252,0.08) 55%, transparent 72%)",
        }}
      />
      <button
        ref={ref}
        type="button"
        onPointerMove={handleMove}
        onPointerLeave={handleLeave}
        onPointerDown={() => setPressed(true)}
        onPointerUp={() => setPressed(false)}
        onPointerCancel={() => setPressed(false)}
        onClick={handleTap}
        aria-label="RADAR Coin — tap to react"
        data-testid="radar-coin-banner"
        className="relative block h-36 w-36 rounded-full outline-none transition-transform duration-200 ease-out focus-visible:ring-2 focus-visible:ring-sky-200/70 sm:h-44 sm:w-44"
        style={{
          transform: `perspective(600px) rotateX(${tilt.x}deg) rotateY(${tilt.y}deg) scale(${
            pressed ? 0.94 : 1
          })`,
          transitionDuration: pressed ? "80ms" : "200ms",
        }}
      >
        <img
          src={RADAR_COIN_DATA_URI}
          alt="RADAR Coin"
          draggable={false}
          className="h-full w-full select-none object-contain drop-shadow-[0_10px_30px_rgba(125,211,252,0.35)]"
        />
        {/* electric pulse on tap */}
        {pulse > 0 && (
          <span
            key={pulse}
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-full border border-sky-200/70"
            style={{ animation: "radar-coin-pulse 600ms ease-out forwards" }}
          />
        )}
      </button>
      <style>{`
        @keyframes radar-coin-pulse {
          0% { transform: scale(0.9); opacity: 0.9; }
          100% { transform: scale(1.35); opacity: 0; }
        }
        @media (prefers-reduced-motion: reduce) {
          [data-testid="radar-coin-banner"] { transition: none !important; }
        }
      `}</style>
    </div>
  );
}
