import { isStaff } from "@/lib/roles";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { acceptedPolicy, readChoices } from "@/lib/data/consents";
import { ProfileScreen } from "@/components/app/profile-screen";

export const metadata = { title: "Profile & settings | Vunata" };

export default async function ProfilePage({ searchParams }: PageProps<"/profile">) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const { user } = session;
  const { chat } = await searchParams;
  const chatId = typeof chat === "string" && /^[1-9]\d*$/.test(chat) ? Number(chat) : null;
  const consent = user.role === "farmer"
    ? { accepted: await acceptedPolicy(user.id), choices: await readChoices(user.id) } : null;
  return (
    <ProfileScreen
      consent={consent}
      name={user.name}
      email={user.email}
      initialLanguage={user.preferredLanguage}
      isAdmin={isStaff(user.role)}
      chatId={chatId && Number.isSafeInteger(chatId) ? chatId : null}
    />
  );
}
