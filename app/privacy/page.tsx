import type { Metadata } from "next";
import { PrivacyNotice } from "@/components/app/privacy-notice";
import { retentionDaysFromEnv } from "@/lib/retention";

export const metadata: Metadata = {
  title: "Privacy and data notice — FarmHack AI",
};

export const dynamic = "force-dynamic";

export default function PrivacyPage() {
  return <PrivacyNotice days={retentionDaysFromEnv()} />;
}
