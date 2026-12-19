export function isStaff(role: string | null | undefined): role is "manager" | "admin" {
  return role === "admin" || role === "manager";
}
