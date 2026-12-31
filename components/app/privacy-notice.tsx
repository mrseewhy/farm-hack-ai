"use client";

import { Policy } from "@/components/marketing/policy";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/marketing/page-header";
import { CONSENT_POLICY_DATE } from "@/lib/consent";
import { t } from "@/lib/i18n";
import { useDocumentLanguage, usePreferredLanguage } from "@/lib/preferences";

export function PrivacyNotice({
  days,
}: {
  days: { conversations: number; telemetry: number; errors: number };
}) {
  const language = usePreferredLanguage();
  useDocumentLanguage(language);
  const sections = [
    ["privacyCollection", t("dataUse", language)],
    ["activityTitle", t("activityPrivacy", language)],
    ["privacyGuest", t("guestPrivacy", language).replace("{chat}", String(days.conversations))],
    ["contactTitle", t("contactPrivacy", language)],
    ["choicesPrivacyTitle", t("choicesPrivacy", language)],
    ["privacyRetention", t("retention", language)
      .replace("{chat}", String(days.conversations))
      .replace("{metrics}", String(days.telemetry))
      .replace("{errors}", String(days.errors))],
    ["enquiryTitle", t("enquiryPrivacy", language)],
    ["privacyControl", t("dataChoices", language)],
  ];
  return (
    <>
      <PageHeader title={t("privacy", language)} description={t("privacySummary", language)} />
      <Policy title={t("privacy", language)}
        date={<time className="mt-1 block text-sm text-muted-foreground" dateTime={CONSENT_POLICY_DATE}>
          {new Intl.DateTimeFormat(({ English: "en-GB", Igbo: "ig", Hausa: "ha", Yoruba: "yo" })[language],
            { dateStyle: "long", timeZone: "UTC" }).format(new Date(CONSENT_POLICY_DATE))}
        </time>}
        sections={sections.map(([key, body]) => ({
          id: key === "enquiryTitle" ? "enquiries" : key, title: t(key, language), body,
        }))}>
        <Link className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary hover:underline" href="/contact?topic=privacy">
          {t("privacyContact", language)} <ArrowRight className="size-4" aria-hidden />
        </Link>
      </Policy>
    </>
  );
}
