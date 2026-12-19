import { ActivityLog } from "@/components/app/activity-log";
import { activityFeed } from "@/lib/data/activity-feed";

export const metadata = { title: "Activity | FarmHack AI" };

export default async function Activity({ searchParams }: PageProps<"/admin/activity">) {
  return <ActivityLog feed={await activityFeed("admin", await searchParams)} />;
}
