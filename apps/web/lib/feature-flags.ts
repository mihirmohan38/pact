import type { OrgFeatures, FeatureFlag } from "@pact/types";

/**
 * Check whether a feature flag is enabled for an org.
 *
 * Feature flags are stored as a JSONB column on the organization row.
 * They default to disabled (false) — every feature must be explicitly enabled.
 *
 * @example
 * const canUseRedlines = hasFeature(org.features, 'redlines')
 */
export function hasFeature(
  features: OrgFeatures | null | undefined,
  flag: FeatureFlag
): boolean {
  if (!features) return false;
  return features[flag] === true;
}

/**
 * Enable a feature flag. Returns the updated features object (does not mutate).
 */
export function enableFeature(
  features: OrgFeatures | null | undefined,
  flag: FeatureFlag
): OrgFeatures {
  return { ...features, [flag]: true };
}

/**
 * Disable a feature flag. Returns the updated features object (does not mutate).
 */
export function disableFeature(
  features: OrgFeatures | null | undefined,
  flag: FeatureFlag
): OrgFeatures {
  return { ...features, [flag]: false };
}
