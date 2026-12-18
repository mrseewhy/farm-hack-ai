import { authMailEnabled } from "@/lib/email";
import { ResetPassword } from "@/components/app/reset-password";

export const metadata = { title: "Reset password | FarmHack AI", referrer: "no-referrer" };

export default async function ResetPage({ searchParams }: PageProps<"/reset-password">) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : undefined;
  return (
    <ResetPassword
      enabled={authMailEnabled}
      fromChat={params.from === "chat"}
      token={params.error ? undefined : token}
      invalid={Boolean(params.error)}
    />
  );
}
