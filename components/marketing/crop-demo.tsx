"use client";

import { useHydrated } from "@/lib/use-hydrated";
import { useState } from "react";
import Image from "next/image";
import { ChevronDown, Languages } from "lucide-react";
import { CropIcon } from "@/components/app/crop-icon";
import { languages, type Language } from "@/lib/preferences";

// Static examples keep the public demo independent of the chat API and usage limits.
type Example = { crop: string; question: string; answer: string };
const examples: Record<Language, { lang: string; cases: Example[] }> = {
  English: {
    lang: "en",
    cases: [
      {
        crop: "Maize",
        question: "I found holes in the new leaves on my maize. What’s eating them?",
        answer: "Insects may be feeding on the leaves. Look inside the rolled leaves for small caterpillars or droppings. Can you see the same damage on nearby plants?",
      },
      {
        crop: "Cassava",
        question: "My cassava leaves have patches of light and dark green. Why?",
        answer: "Several problems can cause this pattern. Is it on the new leaves or the older ones? A photo of the whole plant and a close-up of one leaf would help.",
      },
      {
        crop: "Pepper",
        question: "My pepper plants wilt every afternoon. Do they need more water?",
        answer: "Wilting can have more than one cause. Check whether the soil below the surface is damp. Do the leaves look firm again in the morning?",
      },
    ],
  },
  Yoruba: {
    lang: "yo",
    cases: [
      {
        crop: "Àgbàdo",
        question: "Mo rí ihò lára ewé tuntun àgbàdo mi. Kí ló ń jẹ wọ́n?",
        answer: "Àwọn kòkòrò lè máa jẹ ewé náà. Wo inú àwọn ewé tí ó wé pọ̀ bóyá ìdin kéékèèké tàbí ìgbẹ́ wọn wà níbẹ̀. Ṣé o rí irú ihò yìí lára àwọn àgbàdo tó wà nítòsí?",
      },
      {
        crop: "Ẹ̀gẹ́",
        question: "Àwọ̀ ewé ẹ̀gẹ́ mi dúdú ní ibì kan, ó sì fẹ́ẹ́rẹ́ ní ibòmíràn. Kí ló fà á?",
        answer: "Ohun púpọ̀ ló lè fà á. Ṣé ewé tuntun ni tàbí ewé àtijọ́? Ya fọ́tò gbogbo igi ẹ̀gẹ́ náà àti fọ́tò ewé kan láti sún mọ́ ọn dáadáa.",
      },
      {
        crop: "Ata",
        question: "Ewé ata mi máa ń rọ ní gbogbo ọ̀sán. Ṣé kí n bu omi sí i?",
        answer: "Ohun tó ju ẹyọ kan lọ ló lè mú kí ewé rọ. Yẹ ilẹ̀ tí ó wà lábẹ́ ilẹ̀ òkè wò bóyá ó tutù. Ṣé ewé náà máa ń tún le ní òwúrọ̀?",
      },
    ],
  },
  Hausa: {
    lang: "ha",
    cases: [
      {
        crop: "Masara",
        question: "Na ga ramuka a sabbin ganyen masarata. Me ke cin su?",
        answer: "Wataƙila ƙwari ne ke cin ganyen. A duba cikin ganyen da suka naɗe ko akwai ƙananan tsutsotsi ko kashinsu. Akwai irin waɗannan ramuka a masarar da ke kusa?",
      },
      {
        crop: "Rogo",
        question: "Ganyen rogona suna da launin kore mai haske da mai duhu a wurare daban-daban. Me ya jawo haka?",
        answer: "Abubuwa da dama na iya jawo haka. A sabbin ganye ne ko tsofaffi? Hoton shukar gaba ɗaya da hoton ganye ɗaya daga kusa za su taimaka.",
      },
      {
        crop: "Barkono",
        question: "Ganyen barkonona suna yin laushi kowace rana da rana. Suna buƙatar ƙarin ruwa ne?",
        answer: "Abubuwa da dama na iya sa ganye su yi laushi. A duba ko ƙasar da ke ƙarƙashin saman gona tana da danshi. Ganyen suna farfaɗowa da safe?",
      },
    ],
  },
  Igbo: {
    lang: "ig",
    cases: [
      {
        crop: "Ọka",
        question: "Ahụrụ m oghere n’akwụkwọ ọhụrụ nke ọka m. Gịnị na-eri ha?",
        answer: "O nwere ike ịbụ ụmụ ahụhụ na-eri akwụkwọ ndị ahụ. Lee n’ime akwụkwọ ndị fụkọrọ afụkọ ma è nwere obere ikpuru ma ọ bụ nsị ha. Ị hụrụ ụdị oghere a n’ọka ndị dị nso?",
      },
      {
        crop: "Akpụ",
        question: "Akwụkwọ akpụ m na-acha akwụkwọ ndụ ndụ nke na-enwu ebe ụfọdụ ma gbaa ọchịchịrị ebe ọzọ. Gịnị kpatara ya?",
        answer: "Ọtụtụ ihe nwere ike ịkpata ya. Ọ bụ n’akwụkwọ ọhụrụ ka ọ bụ na nke ochie? Foto osisi ahụ dum na foto otu akwụkwọ e sere nso ga-enyere anyị aka.",
      },
      {
        crop: "Ose",
        question: "Akwụkwọ ose m na-akpọnwụ n’ehihie kwa ụbọchị. Ọ chọrọ mmiri ọzọ?",
        answer: "Ọtụtụ ihe nwere ike ime ka akwụkwọ kpọnwụọ. Lelee ma ala dị n’okpuru elu ala ọ̀ ka dị mmiri. Akwụkwọ ahụ ọ na-alọghachi dị ka ọ dị na mbụ n’ụtụtụ?",
      },
    ],
  },
};

export function CropDemo() {
  const hydrated = useHydrated();
  const [language, setLanguage] = useState<Language>("English");
  const [index, setIndex] = useState(0);
  const { cases, lang } = examples[language];
  const { question, answer } = cases[index];

  return (
    <div id="examples" className="scroll-mt-28 overflow-hidden rounded-3xl border bg-card shadow-[0_10px_46px_-16px_rgba(19,62,41,0.20)]">
      <div className="flex flex-wrap items-center justify-between gap-x-2 border-b bg-sidebar px-4 py-3 sm:px-7">
        <h3 className="font-heading text-lg font-semibold tracking-tight">Sample chat</h3>
        <label className="relative flex items-center text-sm font-medium text-primary">
          <Languages aria-hidden className="pointer-events-none absolute left-2 size-4" />
          <select disabled={!hydrated}
            aria-label="Sample language"
            value={language}
            onChange={(event) => setLanguage(event.target.value as Language)}
            className="min-h-11 cursor-pointer appearance-none rounded-lg border bg-card pr-7 pl-8 hover:bg-muted"
          >
            {languages.map((name) => <option className="bg-background" key={name}>{name}</option>)}
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute right-2 size-4" />
        </label>
      </div>
      <div className="p-4 sm:p-7">
        <div role="group" aria-label="Choose a sample crop" className="grid grid-cols-3 gap-2">
          {cases.map(({ crop }, i) => (
            <button
              type="button" disabled={!hydrated}
              key={i}
              lang={lang}
              aria-pressed={i === index}
              onClick={() => setIndex(i)}
              className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl border py-2 text-sm font-semibold hover:border-primary aria-pressed:border-primary aria-pressed:bg-muted aria-pressed:text-primary aria-pressed:ring-1 aria-pressed:ring-primary lg:flex-row lg:gap-2"
            >
              <CropIcon crop={examples.English.cases[i].crop.toLowerCase()} className="size-8" />
              {crop}
            </button>
          ))}
        </div>
        <div aria-live="polite" aria-atomic="true" className="mt-6 space-y-5 leading-relaxed">
          <p lang={lang} className="ml-auto max-w-[90%] rounded-2xl rounded-br-sm bg-primary text-primary-foreground px-4 py-3 sm:max-w-[83%]">{question}</p>
          <div>
            <div className="mb-2 flex items-center gap-2 font-heading font-semibold">
              <Image src="/brand/icon-192.png" alt="" width={26} height={26} className="rounded-md" />
              FarmHack AI
            </div>
            <p lang={lang}>{answer}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
