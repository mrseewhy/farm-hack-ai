import { authMailEnabled } from "@/lib/email";
import { ResetPassword } from "@/components/app/reset-password";

export const metadata = { title: "Forgot password | Vunata" };

export default async function ForgotPasswordPage({ searchParams }: PageProps<"/forgot-password">) {
  return <ResetPassword enabled={authMailEnabled} fromChat={(await searchParams).from === "chat"} />;
}
