"use server";

import { db } from "@/lib/data/dal";
import { recordActivity } from "@/lib/data/activity";
import { givePermission, saveReceipt, stopPermission } from "@/lib/data/case-updates";
import { currentOwner } from "@/lib/data/owner";
import {
  permissionSchema, receiptSchema, type PermissionInput, type ReceiptInput,
} from "@/lib/data/validation/case";

const no = { ok: false };

/** Record that the farmer's chat showed a withdrawal, or that they confirmed reading it. */
export async function confirmWithdrawal(input: ReceiptInput): Promise<{ ok: boolean }> {
  const parsed = receiptSchema.safeParse(input);
  const owner = parsed.success && await currentOwner();
  if (!parsed.success || !owner) return no;
  return { ok: await db.transaction((tx) => saveReceipt(tx, owner, parsed.data)) };
}

/** Let staff call or message this farmer about one answer. */
export async function agreeToContact(input: PermissionInput): Promise<{ ok: boolean; ending?: string }> {
  const parsed = permissionSchema.safeParse(input);
  const owner = parsed.success && await currentOwner();
  if (!parsed.success || !owner) return no;
  const saved = await db.transaction(async (tx) => {
    const result = await givePermission(tx, owner, parsed.data);
    if (result) await recordActivity(tx, owner, "contact_agreed", result.conversationId);
    return result;
  });
  return saved ? { ok: true, ending: parsed.data.contact.slice(-4) } : no;
}

/** Withdraw that permission and delete the number. */
export async function stopContact(messageId: number): Promise<{ ok: boolean }> {
  const parsed = receiptSchema.shape.messageId.safeParse(messageId);
  const owner = parsed.success && await currentOwner();
  if (!parsed.success || !owner) return no;
  const saved = await db.transaction(async (tx) => {
    const result = await stopPermission(tx, owner, parsed.data);
    if (result) await recordActivity(tx, owner, "contact_stopped", result.conversationId);
    return result;
  });
  return { ok: saved !== null };
}
