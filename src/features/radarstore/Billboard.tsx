import { useEffect, useMemo, useState } from "react";
import { buildBillboardFeed, type FeedItem } from "./feed";

/**
 * RADAR Billboard — rotating content strip rendered over the room.
 * Content comes from the modular feed adapter; demo sources are labelled.
 */
export function Billboard({ onSelectService }: { onSelectService?: (serviceId: string) => void }) {
  const [items, setItems] = useState<FeedItem[]>([]);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void buildBillboardFeed().then((feed) => {
      if (!cancelled) setItems(feed);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (items.length <= 1) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % items.length), 6000);
    return () => window.clearInterval(id);
  }, [items.length]);

  const current = useMemo(() => items[index] ?? null, [items, index]);
  if (!current) return null;

  const isService = current.type === "service" && current.destination.includes("service=");
  const serviceId = isService
    ? decodeURIComponent(current.destination.split("service=")[1] ?? "")
    : null;

  return (
    <div
      className="pointer-events-auto absolute left-1/2 top-4 z-20 w-[min(92vw,640px)] -translate-x-1/2"
      data-testid="radar-billboard"
    >
      <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-black/60 px-4 py-3 backdrop-blur-md">
        <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.18em] text-white/70">
          {current.type}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-white">{current.title}</div>
          <div className="truncate text-[11px] text-white/55">{current.description}</div>
        </div>
        {current.demo && (
          <span className="shrink-0 rounded-full border border-amber-300/30 px-2 py-0.5 text-[9px] uppercase tracking-wider text-amber-200">
            demo
          </span>
        )}
        {serviceId ? (
          <button
            type="button"
            onClick={() => onSelectService?.(serviceId)}
            className="shrink-0 rounded-full bg-white px-3 py-1.5 text-[11px] font-semibold text-black"
          >
            View
          </button>
        ) : (
          <a
            href={current.destination}
            className="shrink-0 rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-white/20"
          >
            Open
          </a>
        )}
      </div>
      {items.length > 1 && (
        <div className="mt-1.5 flex justify-center gap-1">
          {items.map((it, i) => (
            <button
              key={it.id}
              type="button"
              aria-label={`Show billboard item ${i + 1}`}
              onClick={() => setIndex(i)}
              className={`h-1 w-4 rounded-full ${i === index ? "bg-white" : "bg-white/25"}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
