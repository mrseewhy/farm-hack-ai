export const topics = {
  general: "General enquiry",
  support: "Technical support",
  pilot: "Partnerships",
  expertise: "Expert review",
  feedback: "Feedback",
  privacy: "Privacy and data",
} as const;

export const statuses = {
  new: "New",
  active: "In progress",
  resolved: "Resolved",
} as const;

/** A new enquiry should have a first reply within this. */
export const REPLY_HOURS = 48;

/** Where a possible partner is. Each step needs the one before it to be true. */
export const PARTNER_STAGES = {
  talking: "Talking",
  qualified: "Qualified",
  agreed: "Scope signed",
  paid: "Paid",
  renewed: "Renewed",
  declined: "Not going ahead",
} as const;
export type PartnerStage = keyof typeof PARTNER_STAGES;

/** What to check before calling a partner qualified. */
export const QUALIFIED = "A real group of growers, one crop and area, a person who can pay, and a local professional who can review cases.";

export type Topic = keyof typeof topics;
export type Status = keyof typeof statuses;

export const pilotFields = [
  { key: "organisation", label: "Organisation or group", placeholder: "Cooperative name" },
  { key: "area", label: "Region and country", placeholder: "Region, country" },
  { key: "crops", label: "Crops grown", placeholder: "Maize and cassava" },
  { key: "groupSize", label: "Approximate group size", placeholder: "About 30 growers" },
] as const;
