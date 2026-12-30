import { AccountDirectory } from "@/components/app/account-directory";
import { readAccounts } from "@/lib/data/accounts";

export const metadata = { title: "Farmers | Vunata" };

export default async function Farmers({ searchParams }: PageProps<"/admin/farmers">) {
  return <AccountDirectory data={await readAccounts("farmers", await searchParams)} />;
}
