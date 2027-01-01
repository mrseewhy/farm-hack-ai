import { sql } from "drizzle-orm";
import type { db } from "./dal/db";

export const categories = {
  account: ["signup", "sign_in", "session_ended", "role_changed", "language_changed", "password_changed", "export", "policy_accepted", "policy_withdrawn", "choice_given", "choice_stopped", "second_step_on", "sign_in_reset"],
  people: ["invite_farmer", "invite_staff", "cancel_invite", "create_farmer", "edit_farmer", "ban_farmer", "unban_farmer", "delete_farmer", "create_staff", "edit_staff", "ban_staff", "unban_staff", "delete_staff", "recover_staff"],
  chat: ["question", "photo", "feedback", "report_answer", "contact_agreed", "contact_stopped", "chat_removed", "guest_saved"],
  enquiries: ["enquiry_sent", "enquiry_status", "plan_enquiry", "delete_enquiry"],
  reviews: ["view_report", "view_photo", "pause_answers", "resume_answers", "set_operators", "add_cost", "delete_cost", "add_staffed_answer", "record_safety_review", "assign_review", "update_case", "delete_guest_chat"],
  guidance: ["create_guidance", "update_guidance", "submit_guidance_for_review", "publish_guidance", "retire_guidance", "assign_guidance_review", "review_guidance"],
} as const;
/** Codes whose target is an answer, or a chat. Staff see these as the chat's reference. */
export const aboutAnswer = ["record_safety_review", "assign_review", "update_case"] as const;
export const aboutChat = ["photo", "chat_removed", "guest_saved", "feedback", "report_answer", "contact_agreed", "contact_stopped", "view_report", "view_photo", "delete_guest_chat"] as const;
export type ActivityCategory = keyof typeof categories;
export type ActivityCode = typeof categories[ActivityCategory][number];

export function categoryFor(action: string): ActivityCategory | undefined {
  return (Object.keys(categories) as ActivityCategory[]).find(key =>
    (categories[key] as readonly string[]).includes(action));
}

// Internal only. Call with the session owner and the same transaction as the
// change. Guest receipts have no matching account and must not appear here.
export function recordActivity(
  tx: Pick<typeof db, "execute">, actor: string, action: ActivityCode, target: number | null = null,
) {
  return tx.execute(sql`
    INSERT INTO activity_events (user_id, role, action, target_id)
    SELECT id, coalesce(role, 'farmer'), ${action}, ${target}::int
    FROM "user" WHERE id = ${actor}
  `);
}
