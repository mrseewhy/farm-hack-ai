import { authMailEnabled } from "@/lib/email";
import { ResetPassword } from "@/components/app/reset-password";

export default async function ResetPage({
  searchParams,
}: PageProps<"/reset-password">) {
  const params = await searchParams;
  return (
    <ResetPassword
      enabled={authMailEnabled}
      token={typeof params.token === "string" ? params.token : undefined}
      invalid={Boolean(params.error)}
    />
  );
}
