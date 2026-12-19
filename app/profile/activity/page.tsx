import { ActivityLog } from "@/components/app/activity-log";
import { AccountLayout } from "@/components/app/account-panel";
import { activityFeed } from "@/lib/data/activity-feed";

export const metadata = { title: "My activity | FarmHack AI" };

export default async function PersonalActivity({ searchParams }: PageProps<"/profile/activity">) {
  const feed = await activityFeed("profile", await searchParams);
  return (
    <AccountLayout wide>
      <div className="mx-auto w-full min-w-0 max-w-4xl px-4 pt-10 pb-36 sm:px-8 sm:pt-16">
        <ActivityLog feed={feed} />
      </div>
    </AccountLayout>
  );
}
