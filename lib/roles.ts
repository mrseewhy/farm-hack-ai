/** Managers and administrators. They run the service and see every case. */
export function isStaff(role: string | null | undefined): role is "manager" | "admin" {
  return role === "admin" || role === "manager";
}

/** An outside expert. Sees only the cases and guidance assigned to them. */
export function isReviewer(role: string | null | undefined): role is "reviewer" {
  return role === "reviewer";
}

/** Anyone who works in /admin and must sign in with a second step. */
export function isTeam(role: string | null | undefined): role is "manager" | "admin" | "reviewer" {
  return isStaff(role) || isReviewer(role);
}

type Account = { role?: string | null; twoFactorEnabled?: boolean | null };

/** Until the second step is set up, a team account can open nothing in /admin. */
export const staffReady = (user: Account) => isStaff(user.role) && user.twoFactorEnabled === true;
export const teamReady = (user: Account) => isTeam(user.role) && user.twoFactorEnabled === true;
