import { AuthPage } from "@/components/app/auth-page";

export const metadata = { title: "Create account | Vunata" };

export default async function Page({ searchParams }: PageProps<"/signup">) {
  return <AuthPage mode="signup" fromChat={(await searchParams).from === "chat"} />;
}
