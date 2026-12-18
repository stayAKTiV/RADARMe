export interface ResourceSnapshot {
  rendererInstances: number;
  animationLoops: number;
  activeSceneObjects: number;
  geometries: number;
  materials: number;
  textures: number;
  drawCalls: number;
  cacheEntries: number;
  cacheBytes: number;
  disposedResources: number;
  contextLost: boolean;
  transitions: number;
  transitionMs: number[];
}

export interface ResourceBudgets {
  maxRenderers: number;
  maxAnimationLoops: number;
  maxCacheEntries: number;
  maxCacheBytes: number;
}

export const DEFAULT_RESOURCE_BUDGETS: ResourceBudgets = {
  maxRenderers: 1,
  maxAnimationLoops: 1,
  maxCacheEntries: 32,
  maxCacheBytes: 64 * 1024 * 1024,
};

type CacheEntry = { bytes: number; lastUsed: number };

export class WorldResourceManager {
  private readonly budgets: ResourceBudgets;
  private rendererInstances = 0;
  private animationLoops = 0;
  private activeSceneObjects = 0;
  private geometries = 0;
  private materials = 0;
  private textures = 0;
  private drawCalls = 0;
  private disposedResources = 0;
  private contextLost = false;
  private transitions = 0;
  private transitionMs: number[] = [];
  private readonly cache = new Map<string, CacheEntry>();

  constructor(budgets: Partial<ResourceBudgets> = {}) {
    this.budgets = { ...DEFAULT_RESOURCE_BUDGETS, ...budgets };
  }

  registerRenderer(): void {
    const next = this.rendererInstances + 1;
    if (next > this.budgets.maxRenderers) {
      throw new Error(`Renderer budget exceeded: ${next}/${this.budgets.maxRenderers}`);
    }
    this.rendererInstances = next;
  }

  disposeRenderer(): void {
    this.rendererInstances = Math.max(0, this.rendererInstances - 1);
    this.disposedResources += 1;
  }

  registerAnimationLoop(): void {
    const next = this.animationLoops + 1;
    if (next > this.budgets.maxAnimationLoops) {
      throw new Error(`Animation-loop budget exceeded: ${next}/${this.budgets.maxAnimationLoops}`);
    }
    this.animationLoops = next;
  }

  disposeAnimationLoop(): void {
    this.animationLoops = Math.max(0, this.animationLoops - 1);
    this.disposedResources += 1;
  }

  setSceneCounts(
    counts: Partial<
      Pick<
        ResourceSnapshot,
        "activeSceneObjects" | "geometries" | "materials" | "textures" | "drawCalls"
      >
    >,
  ): void {
    this.activeSceneObjects = Math.max(0, counts.activeSceneObjects ?? this.activeSceneObjects);
    this.geometries = Math.max(0, counts.geometries ?? this.geometries);
    this.materials = Math.max(0, counts.materials ?? this.materials);
    this.textures = Math.max(0, counts.textures ?? this.textures);
    this.drawCalls = Math.max(0, counts.drawCalls ?? this.drawCalls);
  }

  cacheAsset(key: string, bytes: number, now = Date.now()): string[] {
    this.cache.set(key, { bytes: Math.max(0, bytes), lastUsed: now });
    const evicted: string[] = [];
    while (
      this.cache.size > this.budgets.maxCacheEntries ||
      this.cacheBytes() > this.budgets.maxCacheBytes
    ) {
      const oldest = [...this.cache.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed)[0];
      if (!oldest) break;
      this.cache.delete(oldest[0]);
      evicted.push(oldest[0]);
      this.disposedResources += 1;
    }
    return evicted;
  }

  touchAsset(key: string, now = Date.now()): void {
    const entry = this.cache.get(key);
    if (entry) entry.lastUsed = now;
  }

  markTransition(durationMs: number): void {
    this.transitions += 1;
    this.transitionMs.push(Math.max(0, durationMs));
    if (this.transitionMs.length > 100) this.transitionMs.shift();
  }

  markContextLost(): void {
    this.contextLost = true;
  }

  markContextRestored(): void {
    this.contextLost = false;
  }

  cacheBytes(): number {
    return [...this.cache.values()].reduce((total, entry) => total + entry.bytes, 0);
  }

  snapshot(): ResourceSnapshot {
    return {
      rendererInstances: this.rendererInstances,
      animationLoops: this.animationLoops,
      activeSceneObjects: this.activeSceneObjects,
      geometries: this.geometries,
      materials: this.materials,
      textures: this.textures,
      drawCalls: this.drawCalls,
      cacheEntries: this.cache.size,
      cacheBytes: this.cacheBytes(),
      disposedResources: this.disposedResources,
      contextLost: this.contextLost,
      transitions: this.transitions,
      transitionMs: [...this.transitionMs],
    };
  }
}
