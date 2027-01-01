// Options shown in forms and checked on the server. Kept apart from the
// schemas, which would add a whole validation library to every chat page.

/** Why a grower is worried about an answer. */
export const reportReasons = ["harmful", "worse", "wrong", "unclear"] as const;

/** How a grower may be contacted about an answer. */
export const contactMethods = ["call", "whatsapp"] as const;
