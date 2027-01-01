/**
 * Versioned consent policy.
 *
 * Bump CONSENT_POLICY_VERSION whenever the privacy notice changes in a way
 * that requires farmers to accept again. The signup form passes this exact
 * value to Better Auth; the user-create hook rejects signups without it and
 * writes an append-only consent record. Farmers who accepted an earlier version
 * are asked again before their next question.
 */
export const CONSENT_POLICY_VERSION = "2026-12-31.3";

/** The date shown on the notice. */
export const CONSENT_POLICY_DATE = "2027-01-01";

export const DATA_PROCESSING_CONSENT = "data_processing";

/** Optional choices. Each is off until the person turns it on, and none affects the others. */
export const CHOICES = ["pilot", "research", "follow_up"] as const;
export type Choice = (typeof CHOICES)[number];

/**
 * Header the signup form sends alongside the Better Auth request.
 *
 * A header is used rather than an extra body field because Better Auth strips
 * unknown body properties before the signup hook runs, and the consent value
 * must be visible to that hook to reject an account without consent.
 */
export const CONSENT_HEADER = "x-farmhack-consent";

/** True only for the currently published policy version. */
export function isAcceptedConsentVersion(value: unknown): boolean {
  return typeof value === "string" && value.trim() === CONSENT_POLICY_VERSION;
}

export type ConsentRecord = {
  consentKey: string;
  policyVersion: string;
  grantedAt: string;
  revokedAt: string | null;
};
