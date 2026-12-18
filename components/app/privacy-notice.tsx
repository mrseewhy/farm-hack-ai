"use client";

import { sectionSpacing } from "@/components/marketing/inner-page";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/marketing/page-header";
import { CONSENT_POLICY_VERSION } from "@/lib/consent";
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
    ["privacyGuest", t("guestPrivacy", language).replace("{chat}", String(days.conversations))],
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
      <article className={`mx-auto max-w-4xl px-5 sm:px-8 ${sectionSpacing}`}>
        <p className="mb-6 text-sm font-medium text-muted-foreground">v{CONSENT_POLICY_VERSION}</p>
        {sections.map(([title, text]) => (
          <section key={title} className="border-t py-10 lg:py-12">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t(title, language)}</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground sm:text-lg">{text}</p>
          </section>
        ))}
        <Link className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary hover:underline" href="/contact?topic=privacy">
          {t("privacyContact", language)} <ArrowRight className="size-4" aria-hidden />
        </Link>
      </article>
    </>
  );
}
