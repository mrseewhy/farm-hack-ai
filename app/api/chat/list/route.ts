import { chatFarmer, reply } from "@/lib/chat-request";
import { chatHistory } from "@/lib/data/chat-history";

export async function GET(request: Request) {
  const farmer = await chatFarmer();
  if (!farmer) return reply({}, 401);
  const page = await chatHistory(farmer, new URL(request.url).searchParams.get("before"));
  return page ? reply(page) : reply({}, 400);
}
