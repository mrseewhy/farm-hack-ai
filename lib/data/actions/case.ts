"use server";

import type { z } from "zod";
import { db } from "@/lib/data/dal";
import { recordActivity } from "@/lib/data/activity";
import { givePermission, saveReceipt, stopPermission } from "@/lib/data/case-updates";
import { currentOwner } from "@/lib/data/owner";
import { ownMessage } from "@/lib/data/public-chat";
import {
  permissionSchema, receiptSchema,
} from "@/lib/data/validation/case";

const no = { ok: false };

/** Record that the farmer's chat showed a withdrawal, or that they confirmed reading it. */
export async function confirmWithdrawal(input: z.input<typeof receiptSchema>): Promise<{ ok: boolean }> {
  const parsed = receiptSchema.safeParse(input);
  const owner = parsed.success && await currentOwner();
  const own = parsed.success && owner && await ownMessage(owner, parsed.data.messageId);
  if (!parsed.success || !owner || !own) return no;
  return { ok: await db.transaction((tx) => saveReceipt(tx, owner, { ...parsed.data, messageId: own.messageId })) };
}

/** Let staff call or message this farmer about one answer. */
export async function agreeToContact(input: z.input<typeof permissionSchema>): Promise<{ ok: boolean; ending?: string }> {
  const parsed = permissionSchema.safeParse(input);
  const owner = parsed.success && await currentOwner();
  const own = parsed.success && owner && await ownMessage(owner, parsed.data.messageId);
  if (!parsed.success || !owner || !own) return no;
  const saved = await db.transaction(async (tx) => {
    const result = await givePermission(tx, owner, { ...parsed.data, messageId: own.messageId });
    if (result) await recordActivity(tx, owner, "contact_agreed", result.conversationId);
    return result;
  });
  return saved ? { ok: true, ending: parsed.data.contact.slice(-4) } : no;
}

/** Withdraw that permission and delete the number. */
export async function stopContact(messageId: string): Promise<{ ok: boolean }> {
  const owner = await currentOwner();
  const own = owner && await ownMessage(owner, messageId);
  if (!owner || !own) return no;
  const saved = await db.transaction(async (tx) => {
    const result = await stopPermission(tx, owner, own.messageId);
    if (result) await recordActivity(tx, owner, "contact_stopped", result.conversationId);
    return result;
  });
  return { ok: saved !== null };
}
