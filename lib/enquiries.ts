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

export type Topic = keyof typeof topics;
export type Status = keyof typeof statuses;

export const pilotFields = [
  { key: "organisation", label: "Organisation or group", placeholder: "Cooperative name" },
  { key: "area", label: "Region and country", placeholder: "Region, country" },
  { key: "crops", label: "Crops grown", placeholder: "Maize and cassava" },
  { key: "groupSize", label: "Approximate group size", placeholder: "About 30 growers" },
] as const;
