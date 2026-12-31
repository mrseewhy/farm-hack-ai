import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { guestReceipt } from "@/lib/data/guest";

/** The signed-in person, or the guest whose private receipt opens their chat. */
export async function currentOwner(): Promise<string | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user.id ?? (await guestReceipt())?.owner ?? null;
}
