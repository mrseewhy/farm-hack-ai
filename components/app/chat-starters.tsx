import { CropIcon } from "./crop-icon";
import { Popover } from "@base-ui/react/popover";
import {
  Bug, Camera, Carrot, CircleDot, Droplets, Image as Photo, Leaf,
  ListChecks, RotateCw, Scan, Sprout, Sun, Wheat, type LucideIcon,
} from "lucide-react";
import { CROPS, UNSPECIFIED_CROP } from "@/lib/crops";
import { t } from "@/lib/i18n";
import type { Language } from "@/lib/preferences";

/**
 * The guided intake prompts shown on an empty chat. Each entry is an i18n key
 * so tapping one composes the farmer's draft in their own language.
 */
const GUIDED_SYMPTOMS = [
  { key: "symptomYellowLeaves", Icon: Sun },
  { key: "symptomDarkSpots", Icon: CircleDot },
  { key: "symptomWilting", Icon: Droplets },
  { key: "symptomHoles", Icon: Scan },
  { key: "symptomInsects", Icon: Bug },
  { key: "symptomLeafCurl", Icon: RotateCw },
  { key: "symptomFruitRot", Icon: Carrot },
] as const;

/**
 * Plant choices. Icons make the choice recognisable without reading, and
 * "plant" keeps the assistant usable when the farmer does not know the name.
 */
const CROP_ICONS: Record<string, LucideIcon> = {
  tomato: CircleDot, pepper: Leaf, maize: Wheat, cassava: Sprout, yam: Carrot,
};
const PLANT_OPTIONS = [
  ...CROPS.map(({ id, labelKey }) => ({ value: id, labelKey, Icon: CROP_ICONS[id] ?? Sprout })),
  { value: UNSPECIFIED_CROP, labelKey: "plantOther", Icon: Scan },
];

function Starter({ label, icon: Icon, title, disabled, children }: {
  label: string;
  icon: LucideIcon;
  title: string;
  disabled: boolean;
  children: React.ReactNode;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger
        disabled={disabled}
        className="inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-xl border bg-card shadow-xs px-2 text-xs leading-4 min-[360px]:px-2.5 font-medium hover:border-primary/50 hover:bg-accent focus-visible:outline-primary data-popup-open:bg-accent sm:gap-2 sm:px-4 sm:text-sm"
      >
        <Icon className="hidden size-4 shrink-0 text-primary min-[375px]:block" aria-hidden />
        {label}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={8} collisionPadding={12} className="z-50 [--radius:0.75rem]">
          <Popover.Popup className="max-h-(--available-height) w-72 max-w-[calc(100vw-1.5rem)] overflow-auto rounded-2xl border bg-popover p-3 text-sm text-popover-foreground shadow-xl">
            <Popover.Title className="px-2 pt-1 pb-2 font-semibold">{title}</Popover.Title>
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Shown before the first question and in a saved chat, so a crop can be corrected. */
export function CropPicker({ language, plant, disabled, setPlant }: {
  language: Language;
  plant: string;
  disabled: boolean;
  setPlant: (value: string) => void;
}) {
  const selected = PLANT_OPTIONS.find(({ value }) => value === plant && value !== UNSPECIFIED_CROP);
  return (
    <Starter disabled={disabled} label={t(selected?.labelKey ?? "chooseCrop", language)} icon={selected?.Icon ?? Sprout} title={t("plantQuestion", language)}>
      <div className="grid grid-cols-2 gap-1">
        {PLANT_OPTIONS.map(({ value, labelKey }) => (
          <Popover.Close
            key={value}
            aria-pressed={plant === value}
            onClick={() => setPlant(value)}
            className="flex min-h-14 items-center gap-2 rounded-lg px-2 text-left hover:bg-muted aria-pressed:bg-muted aria-pressed:text-primary"
          >
            <CropIcon crop={value} className="size-7 shrink-0" />{t(labelKey, language)}
          </Popover.Close>
        ))}
      </div>
    </Starter>
  );
}

export function ChatStarters({ language, plant, disabled, setPlant, addSymptom }: {
  language: Language;
  plant: string;
  disabled: boolean;
  setPlant: (value: string) => void;
  addSymptom: (value: string) => void;
}) {
  return (
    <div className="mt-3 flex justify-center gap-1.5 sm:mt-4 sm:gap-3">
      <CropPicker language={language} plant={plant} setPlant={setPlant} disabled={disabled} />
      <Starter disabled={disabled} label={t("addSigns", language)} icon={ListChecks} title={t("guidedTitle", language)}>
        <div className="grid grid-cols-2 gap-1 [@media(min-height:760px)]:grid-cols-1">
          {GUIDED_SYMPTOMS.map(({ key, Icon }) => (
            <Popover.Close
              key={key}
              onClick={() => addSymptom(t(key, language))}
              className="flex min-h-11 items-center gap-2 rounded-lg px-1 text-left text-[0.8125rem] leading-4 hover:bg-muted"
            >
              <Icon className="size-4 shrink-0 text-primary" />{t(key, language)}
            </Popover.Close>
          ))}
        </div>
      </Starter>
      <Starter disabled={disabled} label={t("photoTips", language)} icon={Photo} title={t("photoTips", language)}>
        <ul className="space-y-3 p-2">
          {[
            { Icon: Scan, key: "tipWholePlant" },
            { Icon: Camera, key: "tipAffectedPart" },
            { Icon: Sun, key: "tipGoodLighting" },
          ].map(({ Icon, key }) => (
            <li key={key} className="flex items-start gap-3">
              <Icon className="mt-0.5 size-4 shrink-0 text-primary" />{t(key, language)}
            </li>
          ))}
        </ul>
      </Starter>
    </div>
  );
}
