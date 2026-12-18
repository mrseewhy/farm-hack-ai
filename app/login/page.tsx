import { AuthPage } from "@/components/app/auth-page";

export const metadata = { title: "Sign in | FarmHack AI" };

export default async function Page({ searchParams }: PageProps<"/login">) {
  return <AuthPage mode="login" fromChat={(await searchParams).from === "chat"} />;
}
