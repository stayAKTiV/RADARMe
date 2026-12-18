export type RenderQualityTier = "mobile" | "balanced" | "high";
export type ShadowMode = "off" | "selective";
export type ContactShadowMode = "none" | "authored";

export interface RenderQualityProfile {
  tier: RenderQualityTier;
  /** Maximum device pixel ratio used by the shared renderer. */
  maxDpr: number;
  /** Lowest adaptive DPR before the renderer stops reducing resolution. */
  minDpr: number;
  /** Cap for texture anisotropy; the renderer may support less. */
  maxAnisotropy: number;
  /** Shadow policy. Selective shadows are reserved for a later fidelity slice. */
  shadowMode: ShadowMode;
  /** Existing authored contact-shadow textures remain the mobile-safe baseline. */
  contactShadowMode: ContactShadowMode;
  /** Future material/environment intensity multiplier. */
  environmentIntensity: number;
  /** Future asset-resolution multiplier for large textures. */
  textureScale: number;
  /** Future budget for dynamically lit point/spot lights. */
  dynamicLightBudget: number;
  /** Whether non-essential animated birds should be active by default. */
  birdsEnabled: boolean;
}

export interface RenderQualityInputs {
  width: number;
  height: number;
  devicePixelRatio?: number;
  hardwareConcurrency?: number;
  saveData?: boolean;
}

const HIGH_PROFILE: RenderQualityProfile = {
  tier: "high",
  maxDpr: 2,
  minDpr: 1,
  maxAnisotropy: 16,
  shadowMode: "off",
  contactShadowMode: "authored",
  environmentIntensity: 1,
  textureScale: 1,
  dynamicLightBudget: 12,
  birdsEnabled: true,
};

const BALANCED_PROFILE: RenderQualityProfile = {
  tier: "balanced",
  maxDpr: 1.5,
  minDpr: 1,
  maxAnisotropy: 8,
  shadowMode: "off",
  contactShadowMode: "authored",
  environmentIntensity: 0.9,
  textureScale: 0.85,
  dynamicLightBudget: 8,
  birdsEnabled: true,
};

const MOBILE_PROFILE: RenderQualityProfile = {
  tier: "mobile",
  maxDpr: 1.25,
  minDpr: 1,
  maxAnisotropy: 4,
  shadowMode: "off",
  contactShadowMode: "authored",
  environmentIntensity: 0.82,
  textureScale: 0.75,
  dynamicLightBudget: 6,
  birdsEnabled: false,
};

/**
 * Select a deterministic render profile from viewport and capability hints.
 * Keep this pure so quality selection can be tested without a browser.
 */
export function getRenderQualityProfile({
  width,
  height,
  devicePixelRatio = 1,
  hardwareConcurrency = 8,
  saveData = false,
}: RenderQualityInputs): RenderQualityProfile {
  const shortEdge = Math.min(width, height);
  const isSmallViewport = shortEdge <= 620 || width <= 820;
  const isConstrainedDevice = hardwareConcurrency <= 4 || devicePixelRatio >= 2.5 || saveData;

  if (isSmallViewport && isConstrainedDevice) return MOBILE_PROFILE;
  if (isSmallViewport || isConstrainedDevice) return BALANCED_PROFILE;
  return HIGH_PROFILE;
}

/** Resolve browser capabilities without making the profile API browser-dependent. */
export function detectRenderQualityProfile(width: number, height: number): RenderQualityProfile {
  const navigatorLike =
    typeof navigator === "undefined"
      ? undefined
      : (navigator as Navigator & { connection?: { saveData?: boolean } });
  return getRenderQualityProfile({
    width,
    height,
    devicePixelRatio: typeof window === "undefined" ? 1 : window.devicePixelRatio || 1,
    hardwareConcurrency: navigatorLike?.hardwareConcurrency ?? 8,
    saveData: navigatorLike?.connection?.saveData ?? false,
  });
}
