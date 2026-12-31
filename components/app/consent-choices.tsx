import { CHOICES, type Choice } from "@/lib/consent";
import { t } from "@/lib/i18n";
import type { Language } from "@/lib/preferences";

/** The optional choices. Uncontrolled in a form, or saved one at a time with `onChange`. */
export function ConsentChoices({ language, chosen = [], disabled, onChange }: {
  language: Language; chosen?: readonly Choice[]; disabled?: boolean;
  onChange?: (choice: Choice, on: boolean) => void;
}) {
  return CHOICES.map((choice) => (
    <label key={choice} className="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-sm leading-5">
      <input type="checkbox" name="choices" value={choice} disabled={disabled}
        {...(onChange ? { checked: chosen.includes(choice), onChange: (event) => onChange(choice, event.target.checked) } : {})}
        className="mt-0.5 size-5 shrink-0 accent-primary" />
      <span>
        <span className="block font-semibold">{t(`choice_${choice}`, language)}</span>
        <span className="block text-pretty text-muted-foreground">{t(`choice_${choice}_info`, language)}</span>
      </span>
    </label>
  ));
}

/** The one required tick, linked to the full notice. */
export function PolicyCheckbox({ language, disabled }: { language: Language; disabled?: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <input id="consent" name="consent" type="checkbox" required disabled={disabled} className="mt-0.5 size-5 shrink-0 accent-primary" />
      <label htmlFor="consent" className="text-sm leading-5 text-pretty text-muted-foreground">
        {t("consentAgree", language)}{" "}
        <a href="/privacy" target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-4">
          {t("consentReadNotice", language)}
        </a>
      </label>
    </div>
  );
}
