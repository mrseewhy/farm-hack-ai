import { headers } from "next/headers";
import { JoinScreen } from "@/components/app/join-screen";
import { auth } from "@/lib/auth";
import { readInvitation } from "@/lib/data/invitations";
import { tokenSchema } from "@/lib/data/validation/invitation";

export const metadata = {
  title: "Join | Vunata",
  // The link is a secret. Keep it out of other sites' logs and search results.
  referrer: "no-referrer",
  robots: { index: false },
};

export default async function JoinPage({ searchParams }: PageProps<"/join">) {
  const token = tokenSchema.safeParse((await searchParams).token);
  const [invitation, session] = await Promise.all([
    token.success ? readInvitation(token.data) : null,
    auth.api.getSession({ headers: await headers() }),
  ]);
  return (
    <JoinScreen
      token={invitation && token.success ? token.data : null}
      farmer={invitation?.farmer ?? false}
      recovery={invitation?.recovery ?? false}
      signedIn={Boolean(session)}
    />
  );
}
