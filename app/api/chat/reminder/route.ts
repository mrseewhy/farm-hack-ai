import { chatFarmer, reply } from "@/lib/chat-request";
import { followUpReminder } from "@/lib/data/chat-history";
import { followUpReminderHours, reminderCutoff } from "@/lib/reminders";

export async function GET() {
  const farmer = await chatFarmer();
  if (!farmer) return reply({}, 401);
  return reply({ reminder: await followUpReminder(farmer, reminderCutoff(new Date(), followUpReminderHours())) });
}
