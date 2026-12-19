import { AccountDirectory } from "@/components/app/account-directory";
import { readAccounts } from "@/lib/data/accounts";

export const metadata = { title: "Admins | FarmHack AI" };

export default async function Admins({ searchParams }: PageProps<"/admin/admins">) {
  return <AccountDirectory data={await readAccounts("admins", await searchParams)} />;
}
