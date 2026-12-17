"use client";

import Link from "next/link";
import { Brand } from "@/components/app/brand";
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
  return (
    <main className="mx-auto min-h-dvh max-w-3xl space-y-6 px-5 py-10 leading-7 sm:px-8">
      <Brand href="/" />
      <h1 className="text-3xl font-semibold">{t("privacy", language)}</h1>
      <p className="text-sm text-muted-foreground">v{CONSENT_POLICY_VERSION}</p>
      <p>{t("dataUse", language)}</p>
      <p>
        {t("retention", language)
          .replace("{chat}", String(days.conversations))
          .replace("{metrics}", String(days.telemetry))
          .replace("{errors}", String(days.errors))}
      </p>
      <p>{t("dataChoices", language)}</p>
      <div className="flex flex-wrap gap-4">
        <Link href="/signup" className="underline">
          {t("createAccount", language)}
        </Link>
        <Link href="/profile" className="underline">
          {t("profileSettings", language)}
        </Link>
      </div>
    </main>
  );
}
