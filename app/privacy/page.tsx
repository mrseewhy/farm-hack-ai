import { Site } from "@/components/marketing/site";
import type { Metadata } from "next";
import { PrivacyNotice } from "@/components/app/privacy-notice";
import { retentionDaysFromEnv } from "@/lib/retention";

export const metadata: Metadata = {
  title: "Privacy Policy | FarmHack AI",
};

export const dynamic = "force-dynamic";

export default function PrivacyPage() {
  return <Site><PrivacyNotice days={retentionDaysFromEnv()} /></Site>;
}
