/**
 * RADARMe — Room View Controller
 * ==============================
 *
 * The single owner of *how a visitor looks around a room*. It separates five
 * concerns that were previously tangled inside each stage's effect:
 *
 *   1. Full-screen touch input   — the whole viewport is the interaction surface
 *   2. Allowed camera movement   — yaw/pitch clamped to a configurable envelope
 *   3. Viewport boundaries       — responsive bounds, recomputed on resize
 *   4. Object selection          — a raycast happens only on a confirmed tap
 *   5. Tap vs drag recognition   — a movement threshold AND a time threshold
 *
 * Framework-independent by design: no React, no DOM, no Three.js. The host
 * feeds it pointer coordinates and asks it what the camera should do. That
 * makes every rule below unit-testable on Node, which is the only way to prove
 * "a drag can never activate an object" without a browser.
 *
 * HARD RULES ENCODED HERE
 * -----------------------
 *  - A gesture that moved more than `tapSlopPx` is a DRAG. It can never
 *    activate an object, no matter where the pointer ends up.
 *  - A gesture that lasted longer than `tapMaxMs` is not a tap either.
 *  - The camera can never leave the envelope. Clamping happens on the target,
 *    so the smoothed value can never overshoot past the limit.
 *  - A gesture that starts inside an exclusion zone (safe-area inset, HUD,
 *    return control) is ignored entirely — it never moves the camera and never
 *    selects.
 *  - `pointercancel` / `lostpointercapture` end the gesture cleanly and
 *    suppress selection, so an interrupted gesture never fires a stray tap.
 *
 * The boundary constrains *camera angles*, never the canvas size. The room
 * stays full-bleed; only the view envelope is bounded.
 */

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export interface ViewEnvelope {
  /** Minimum yaw, radians (negative = look left). */
  yawMin: number;
  /** Maximum yaw, radians (positive = look right). */
  yawMax: number;
  /** Minimum pitch, radians (negative = look down). */
  pitchMin: number;
  /** Maximum pitch, radians (positive = look up). */
  pitchMax: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Safe-area insets, in CSS pixels. Mirrors `env(safe-area-inset-*)`. */
export interface SafeAreaInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ViewState {
  yaw: number;
  pitch: number;
}

export type GestureOutcome =
  /** A confirmed tap. The host may raycast at (x, y). */
  | { kind: "tap"; x: number; y: number }
  /** A camera drag. The host must NOT select anything. */
  | { kind: "drag"; movedPx: number }
  /** Nothing happened — excluded start, cancelled, or no gesture. */
  | { kind: "none"; reason: "excluded" | "cancelled" | "idle" | "held" };

export interface RoomViewControllerOptions {
  /** The camera envelope. Required — there is no unbounded default. */
  envelope: ViewEnvelope;
  /** Movement (px, Manhattan) at or below which a gesture may be a tap. */
  tapSlopPx?: number;
  /** Longest gesture (ms) that may still count as a tap. */
  tapMaxMs?: number;
  /** Yaw change per horizontal pixel dragged. */
  yawPerPx?: number;
  /** Pitch change per vertical pixel dragged. */
  pitchPerPx?: number;
  /** Smoothing rate for the exponential follow. Higher = snappier. */
  smoothing?: number;
  /** Whether the boundary is drawn. Data only — the host decides the look. */
  showBoundary?: boolean;
  /** Injectable clock, for tests. */
  now?: () => number;
}

export const DEFAULT_ENVELOPE: ViewEnvelope = {
  yawMin: -1.05,
  yawMax: 1.05,
  pitchMin: -0.3,
  pitchMax: 0.45,
};

const DEFAULTS = {
  tapSlopPx: 8,
  tapMaxMs: 400,
  yawPerPx: 0.0026,
  pitchPerPx: 0.002,
  smoothing: 7.5,
  showBoundary: false,
} as const;

/* ------------------------------------------------------------------ */
/* Geometry helpers                                                    */
/* ------------------------------------------------------------------ */

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function pointInRect(x: number, y: number, rect: Rect): boolean {
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

/**
 * The four rectangles a safe-area inset carves out of the viewport. A gesture
 * starting in any of them is ignored, so the notch and the home indicator can
 * never begin a camera drag.
 */
export function safeAreaRects(
  viewport: { width: number; height: number },
  insets: SafeAreaInsets,
): Rect[] {
  const { width, height } = viewport;
  const rects: Rect[] = [];
  if (insets.top > 0) rects.push({ x: 0, y: 0, width, height: insets.top });
  if (insets.bottom > 0)
    rects.push({ x: 0, y: height - insets.bottom, width, height: insets.bottom });
  if (insets.left > 0) rects.push({ x: 0, y: 0, width: insets.left, height });
  if (insets.right > 0) rects.push({ x: width - insets.right, y: 0, width: insets.right, height });
  return rects;
}

/* ------------------------------------------------------------------ */
/* Controller                                                          */
/* ------------------------------------------------------------------ */

export class RoomViewController {
  private readonly envelope: ViewEnvelope;
  private readonly tapSlopPx: number;
  private readonly tapMaxMs: number;
  private readonly yawPerPx: number;
  private readonly pitchPerPx: number;
  private readonly smoothing: number;
  private readonly now: () => number;

  /** Whether the boundary is drawn. The host reads this; the controller never draws. */
  showBoundary: boolean;

  private view: ViewState = { yaw: 0, pitch: 0 };
  private target: ViewState = { yaw: 0, pitch: 0 };

  private active = false;
  private pointerId: number | null = null;
  private startX = 0;
  private startY = 0;
  private lastX = 0;
  private lastY = 0;
  private movedPx = 0;
  private startedAt = 0;
  private cancelled = false;

  private viewport = { width: 0, height: 0 };
  private insets: SafeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  private exclusions: Rect[] = [];

  constructor(options: RoomViewControllerOptions) {
    this.envelope = options.envelope;
    this.tapSlopPx = options.tapSlopPx ?? DEFAULTS.tapSlopPx;
    this.tapMaxMs = options.tapMaxMs ?? DEFAULTS.tapMaxMs;
    this.yawPerPx = options.yawPerPx ?? DEFAULTS.yawPerPx;
    this.pitchPerPx = options.pitchPerPx ?? DEFAULTS.pitchPerPx;
    this.smoothing = options.smoothing ?? DEFAULTS.smoothing;
    this.showBoundary = options.showBoundary ?? DEFAULTS.showBoundary;
    this.now = options.now ?? (() => Date.now());
  }

  /* ---------------------------------------------------------------- */
  /* Viewport & exclusions                                             */
  /* ---------------------------------------------------------------- */

  /**
   * Recompute the interaction surface. Called on mount, resize and
   * orientation change. The canvas itself is never resized by this — only the
   * bounds the controller reasons about.
   */
  setViewport(width: number, height: number, insets?: SafeAreaInsets): void {
    this.viewport = { width, height };
    if (insets) this.insets = insets;
  }

  getViewport(): { width: number; height: number } {
    return { ...this.viewport };
  }

  /**
   * Register an interface-control rectangle the controller must ignore — the
   * HUD, the return control, any floating button. Exclusions are additive and
   * replaceable; `clearExclusions()` resets them.
   */
  setExclusions(rects: Rect[]): void {
    this.exclusions = rects.map((r) => ({ ...r }));
  }

  addExclusion(rect: Rect): void {
    this.exclusions.push({ ...rect });
  }

  clearExclusions(): void {
    this.exclusions = [];
  }

  /** Every rectangle a gesture must not start in: safe-area insets + controls. */
  blockedRects(): Rect[] {
    return [...safeAreaRects(this.viewport, this.insets), ...this.exclusions];
  }

  /** True when a point is inside a safe-area inset or a registered control. */
  isExcluded(x: number, y: number): boolean {
    return this.blockedRects().some((r) => pointInRect(x, y, r));
  }

  /* ---------------------------------------------------------------- */
  /* Gesture lifecycle                                                 */
  /* ---------------------------------------------------------------- */

  /**
   * Begin a gesture. Returns false when the gesture is refused (excluded start
   * or a gesture already in flight), so the host knows not to capture the
   * pointer.
   */
  pointerDown(pointerId: number, x: number, y: number): boolean {
    if (this.active) return false;
    if (this.isExcluded(x, y)) return false;

    this.active = true;
    this.pointerId = pointerId;
    this.startX = x;
    this.startY = y;
    this.lastX = x;
    this.lastY = y;
    this.movedPx = 0;
    this.startedAt = this.now();
    this.cancelled = false;
    return true;
  }

  /** Update the drag. Clamps the *target*, so the smoothed view cannot overshoot. */
  pointerMove(x: number, y: number): void {
    if (!this.active) return;
    const dx = x - this.lastX;
    const dy = y - this.lastY;
    this.movedPx += Math.abs(dx) + Math.abs(dy);
    this.lastX = x;
    this.lastY = y;

    this.target = {
      yaw: clamp(this.target.yaw - dx * this.yawPerPx, this.envelope.yawMin, this.envelope.yawMax),
      pitch: clamp(
        this.target.pitch + dy * this.pitchPerPx,
        this.envelope.pitchMin,
        this.envelope.pitchMax,
      ),
    };
  }

  /**
   * End a gesture and classify it. A tap is returned ONLY when the gesture
   * moved within the slop AND finished within the time budget AND was not
   * cancelled. Everything else is a drag or nothing.
   */
  pointerUp(x: number, y: number): GestureOutcome {
    if (!this.active) return { kind: "none", reason: "idle" };
    const wasCancelled = this.cancelled;
    const movedPx = this.movedPx;
    const elapsed = this.now() - this.startedAt;
    this.endGesture();

    if (wasCancelled) return { kind: "none", reason: "cancelled" };
    if (movedPx > this.tapSlopPx) return { kind: "drag", movedPx };
    if (elapsed > this.tapMaxMs) return { kind: "none", reason: "held" };
    return { kind: "tap", x, y };
  }

  /**
   * A gesture was interrupted (pointercancel, lostpointercapture, blur). The
   * gesture ends and can never produce a tap.
   */
  pointerCancel(): void {
    if (!this.active) return;
    this.cancelled = true;
    this.endGesture();
  }

  private endGesture(): void {
    this.active = false;
    this.pointerId = null;
    this.cancelled = false;
  }

  get isActive(): boolean {
    return this.active;
  }

  get activePointerId(): number | null {
    return this.pointerId;
  }

  /* ---------------------------------------------------------------- */
  /* Camera                                                            */
  /* ---------------------------------------------------------------- */

  /** Advance the smoothed view toward the target. `dt` in seconds. */
  update(dt: number): ViewState {
    const k = 1 - Math.exp(-this.smoothing * Math.max(0, dt));
    this.view = {
      yaw: this.view.yaw + (this.target.yaw - this.view.yaw) * k,
      pitch: this.view.pitch + (this.target.pitch - this.view.pitch) * k,
    };
    return this.view;
  }

  getView(): ViewState {
    return { ...this.view };
  }

  getTarget(): ViewState {
    return { ...this.target };
  }

  /** Snap both the view and the target to a pose. Used on arrival. */
  setView(yaw: number, pitch: number): void {
    const clamped = {
      yaw: clamp(yaw, this.envelope.yawMin, this.envelope.yawMax),
      pitch: clamp(pitch, this.envelope.pitchMin, this.envelope.pitchMax),
    };
    this.view = { ...clamped };
    this.target = { ...clamped };
  }

  /** True when the view is at (or past) an envelope edge. */
  atBoundary(): boolean {
    const eps = 1e-4;
    return (
      this.target.yaw <= this.envelope.yawMin + eps ||
      this.target.yaw >= this.envelope.yawMax - eps ||
      this.target.pitch <= this.envelope.pitchMin + eps ||
      this.target.pitch >= this.envelope.pitchMax - eps
    );
  }

  getEnvelope(): ViewEnvelope {
    return { ...this.envelope };
  }
}

export function createRoomViewController(options: RoomViewControllerOptions): RoomViewController {
  return new RoomViewController(options);
}
