import type { Metadata } from "next";
import { Site, contactDetails } from "@/components/marketing/site";
import { Hero, ChatActions } from "@/components/marketing/hero";
import { CropProblem } from "@/components/marketing/crop-problem";
import { SampleQuestions, FarmingCommunities } from "@/components/marketing/home-overview";
import { Questions } from "@/components/marketing/questions";
import { section } from "@/components/marketing/inner-page";
import { Farmland } from "@/components/marketing/farmland";

export const metadata: Metadata = {
  title: "FarmHack AI | Crop health guidance",
  description: "Get an initial AI assessment of a crop problem in English, Yoruba, Hausa or Igbo. Share symptoms or a photo, or explore a pilot for your farmer group.",
};

export default function Home() {
  const { whatsappUrl } = contactDetails();
  return (
    <Site>
      <Hero />
      <SampleQuestions />
      <CropProblem />
      <FarmingCommunities />
      <Questions />
      <section aria-labelledby="ask-title" className={`${section} flex flex-col items-center text-center`}>
        <h2 id="ask-title" className="text-[clamp(2.25rem,4.5vw,4rem)] leading-[1.06] font-semibold tracking-[-0.045em] text-balance">
          What have you noticed <span className="text-primary">on your farm?</span>
        </h2>
        <p className="mt-5 max-w-lg text-pretty text-muted-foreground sm:text-lg">
          Tell us which crop you’re growing and what changed. You can ask in English, Yoruba, Hausa or Igbo.
        </p>
        <ChatActions whatsappUrl={whatsappUrl} />
      </section>
      <Farmland />
    </Site>
  );
}
