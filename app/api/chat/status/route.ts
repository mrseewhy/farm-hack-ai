import { chatFarmer, reply } from "@/lib/chat-request";
import { chatVersion } from "@/lib/data/chat-history";
import { ownChat } from "@/lib/data/public-chat";
import { guestReceipt } from "@/lib/data/guest";

/** Has this chat changed? With an id it is the farmer's own. Without one it is this browser's guest chat. */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  let owner: { owner: string; id: number } | null;
  if (id === null) {
    owner = await guestReceipt();
  } else {
    const farmer = await chatFarmer();
    owner = farmer ? { owner: farmer, id: await ownChat(farmer, id) ?? 0 } : null;
  }
  if (!owner) return reply({}, 401);
  const version = await chatVersion(owner.owner, owner.id);
  return version ? reply({ version }) : reply({}, 404);
}
