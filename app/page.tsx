import type { Metadata } from "next";
import { Site, contactDetails } from "@/components/marketing/site";
import { Hero, ChatActions } from "@/components/marketing/hero";
import { CropProblem } from "@/components/marketing/crop-problem";
import { CropSupport, SampleQuestions, FarmingCommunities } from "@/components/marketing/home-overview";
import { Questions } from "@/components/marketing/questions";
import { Farmland } from "@/components/marketing/farmland";

export const metadata: Metadata = {
  title: "FarmHack AI | Crop health guidance for Nigerian farmers",
  description: "Describe a crop problem or share a photo. Explore possible causes and what to check next in English, Yoruba, Hausa or Igbo.",
};

export default function Home() {
  const { whatsappUrl } = contactDetails();
  return (
    <Site>
      <Hero whatsappUrl={whatsappUrl} />
      <CropSupport />
      <CropProblem />
      <SampleQuestions />
      <FarmingCommunities />
      <Questions />
      <section aria-labelledby="ask-title" className="flex flex-col items-center mx-auto max-w-7xl px-5 pt-14 text-center sm:pt-20">
        <h2 id="ask-title" className="text-[clamp(2.25rem,4.5vw,4rem)] leading-[1.06] font-semibold tracking-[-0.045em] text-balance">
          What have you noticed <span className="text-primary">on your farm?</span>
        </h2>
        <p className="mt-5 max-w-lg text-pretty text-muted-foreground sm:text-lg">
          Start with the name of your crop and the first change you saw.
        </p>
        <ChatActions whatsappUrl={whatsappUrl} />
      </section>
      <Farmland />
    </Site>
  );
}
